import path from 'node:path';
import { auditVault } from '../audit.mjs';
import { loadVaultConfig } from '../config.mjs';
import {
  atomicWriteFile,
  escapeRegExp,
  formatDateTimeLocal,
  formatDateYMD,
  readSafe,
  withVaultLock,
} from '../fs-utils.mjs';
import { parseEvents, parseHot, parseNow } from '../parser.mjs';
import { resolveDataDir } from '../paths.mjs';
import { TEMPLATE_EVENTS } from '../templates.mjs';
import {
  assertValidLayer,
  assertValidYMD,
  checkAutonomy,
  formatEventBlock,
  insertEventBlock,
  nextSequenceId,
  normalizeNowDate,
  recordAuditLog,
  removeSectionByHeading,
  replaceSectionByHeading,
  upsertHotEntry,
  upsertNowEntry,
} from './helpers.mjs';

/**
 * Directly record a fact/preference when user explicitly asks ("记住这个") or autonomy tier allows.
 */
export function directRecord(
  vaultRoot,
  {
    title,
    fact,
    source = '用户明确要求记住',
    client = 'unknown',
    tags = [],
    targetLayer = 'EVENTS',
    hotId,
    scope,
    hotSummary,
    nowId,
    nowSummary,
    reviewBy,
    explicitUserRequest = false,
    nowDate = new Date(),
  } = {}
) {
  if (!String(fact ?? '').trim() && !String(hotSummary ?? '').trim() && !String(nowSummary ?? '').trim()) {
    throw new Error('fact / hotSummary / nowSummary 至少填写一项');
  }
  const nowObj = normalizeNowDate(nowDate);
  const dataDir = resolveDataDir(vaultRoot);
  const cfg = loadVaultConfig(vaultRoot);
  const layer = assertValidLayer(targetLayer || 'EVENTS');
  const touchesHot = layer === 'HOT' || Boolean(hotSummary);

  checkAutonomy({
    autonomy: cfg.autonomy,
    targetLayer: touchesHot ? 'HOT' : layer,
    confirmedByUser: explicitUserRequest,
    explicitUserRequest,
    actionLabel: '直接写入正式记忆',
  });

  return withVaultLock(dataDir, () => {
    const eventsFile = path.join(dataDir, 'EVENTS.md');
    const hotFile = path.join(dataDir, 'HOT.md');
    const nowFile = path.join(dataDir, 'NOW.md');

    const today = formatDateYMD(nowObj);
    const eventsRaw = readSafe(eventsFile) || TEMPLATE_EVENTS;
    const existingCards = parseEvents(eventsRaw);
    const cardId = nextSequenceId(existingCards.map((c) => c.id), 'E', today);

    const pointers = [];
    let hotRes = null;
    let nowRes = null;

    if (touchesHot) {
      const summary = hotSummary || fact;
      hotRes = upsertHotEntry(readSafe(hotFile), { hotId, scope, refs: [cardId], summary });
      pointers.push(hotRes.hotId);
    }

    if (layer === 'NOW' || nowSummary) {
      const dueDate = reviewBy
        ? assertValidYMD(reviewBy, 'reviewBy')
        : formatDateYMD(new Date(nowObj.getTime() + cfg.defaultNowDays * 86400000));
      const summary = nowSummary || fact;
      nowRes = upsertNowEntry(readSafe(nowFile), { nowId, reviewBy: dueDate, refs: [cardId], summary });
      pointers.push(nowRes.nowId);
    }

    const block = formatEventBlock({
      id: cardId,
      title: title || (fact || hotSummary || nowSummary).slice(0, 32),
      time: formatDateTimeLocal(nowObj),
      source,
      client,
      tags,
      pointers,
      fact: fact || hotSummary || nowSummary,
    });
    atomicWriteFile(eventsFile, insertEventBlock(eventsRaw, block));
    if (hotRes) atomicWriteFile(hotFile, hotRes.text);
    if (nowRes) atomicWriteFile(nowFile, nowRes.text);

    recordAuditLog(vaultRoot, 'record', { cardId, hotId: hotRes?.hotId ?? null, nowId: nowRes?.nowId ?? null, targetLayer: layer, client });
    return {
      cardId,
      hotId: hotRes?.hotId ?? null,
      nowId: nowRes?.nowId ?? null,
      audit: auditVault(vaultRoot, { nowDate: nowObj }),
    };
  });
}

function cleanRefsInSectionedFile(rawText, cardId, headingRegexFn) {
  if (!rawText) return { text: rawText, changed: false, removedIds: [], updatedIds: [] };
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const removedIds = [];
  const updatedIds = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const m = headingRegexFn(line);
    if (!m) {
      out.push(line);
      i += 1;
      continue;
    }

    const entryId = m[1];
    const parts = (m[2] ?? '').split(/[｜|]/).map((s) => s.trim()).filter(Boolean);
    const refsPartIdx = parts.findIndex((p) => /^refs\s*:/i.test(p));
    let refs = [];
    if (refsPartIdx >= 0) {
      refs = parts[refsPartIdx]
        .replace(/^refs\s*:\s*/i, '')
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }

    // Collect body until next heading
    const body = [];
    let j = i + 1;
    while (j < lines.length && !lines[j].startsWith('### ') && !lines[j].startsWith('## ')) {
      body.push(lines[j]);
      j += 1;
    }

    if (refs.includes(cardId)) {
      const remaining = refs.filter((r) => r !== cardId);
      if (remaining.length === 0) {
        removedIds.push(entryId);
        i = j;
        continue;
      } else {
        parts[refsPartIdx] = `refs: ${remaining.join(', ')}`;
        out.push(`### ${entryId}｜${parts.join('｜')}`);
        out.push(...body);
        updatedIds.push(entryId);
        i = j;
        continue;
      }
    }

    out.push(line, ...body);
    i = j;
  }

  return {
    text: out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    changed: removedIds.length > 0 || updatedIds.length > 0,
    removedIds,
    updatedIds,
  };
}

/**
 * Truly forget a memory: deletes the EVENTS.md card AND cascades to remove/clean HOT.md & NOW.md entries.
 */
export function forgetMemory(vaultRoot, { cardId, hotId, reason = '用户要求忘记', client = 'unknown', confirmedByUser = false } = {}) {
  if (!confirmedByUser) {
    throw new Error('MANDATE_REQUIRED: 删除/遗忘记忆必须经过用户明确确认（confirmedByUser: true）');
  }
  if (!cardId && !hotId) {
    throw new Error('cardId 或 hotId 至少提供一项');
  }
  const dataDir = resolveDataDir(vaultRoot);

  return withVaultLock(dataDir, () => {
    const eventsFile = path.join(dataDir, 'EVENTS.md');
    const hotFile = path.join(dataDir, 'HOT.md');
    const nowFile = path.join(dataDir, 'NOW.md');

    let cardRemoved = false;
    const removedHotIds = [];
    const removedNowIds = [];
    const warnings = [];

    if (cardId) {
      const eventsRaw = readSafe(eventsFile);
      let targetCard = null;
      let otherActiveCards = [];
      if (eventsRaw) {
        const allCards = parseEvents(eventsRaw);
        targetCard = allCards.find((c) => c.id === cardId) || null;
        otherActiveCards = allCards.filter(
          (c) => c.id !== cardId && !c.supersededBy && !/已被.+替代/i.test(c.status)
        );
        const brokenOld = allCards.filter((c) => c.supersededBy === cardId);
        if (brokenOld.length) {
          warnings.push(`旧卡 ${brokenOld.map((c) => c.id).join(', ')} 曾标注被 ${cardId} 替代，请确认是否需同步清理`);
        }

        const res = removeSectionByHeading(eventsRaw, new RegExp(`^##\\s+${escapeRegExp(cardId)}(?:\\s*[｜|\\s]|$)`));
        if (res.removed) {
          atomicWriteFile(eventsFile, res.text);
          cardRemoved = true;
        }
      }

      let hotRaw = readSafe(hotFile);
      if (hotRaw) {
        const cleaned = cleanRefsInSectionedFile(hotRaw, cardId, (line) => /^###\s+([A-Z]+-\d+)\s*(?:[｜|](.*))?$/.exec(line));
        if (cleaned.changed) {
          hotRaw = cleaned.text;
          atomicWriteFile(hotFile, hotRaw);
          removedHotIds.push(...cleaned.removedIds);
        }
      }

      let nowRaw = readSafe(nowFile);
      if (nowRaw) {
        const cleaned = cleanRefsInSectionedFile(nowRaw, cardId, (line) => /^###\s+(N-\d+)\s*(?:[｜|](.*))?$/.exec(line));
        if (cleaned.changed) {
          nowRaw = cleaned.text;
          atomicWriteFile(nowFile, nowRaw);
          removedNowIds.push(...cleaned.removedIds);
        }
      }

      // Legacy DSH cascade: clean HOT/NOW entries linked only via card's `结论指针` (no refs: header)
      if (cardRemoved && targetCard?.pointers?.length) {
        for (const ptrId of targetCard.pointers) {
          if (removedHotIds.includes(ptrId) || removedNowIds.includes(ptrId)) continue;
          const shared = otherActiveCards.some((c) => c.pointers.includes(ptrId));
          if (shared) {
            warnings.push(`便签/近况 ${ptrId} 同时被其他活跃事件卡引用，已保留，请按需人工精简`);
            continue;
          }
          if (/^N-\d+$/.test(ptrId) && nowRaw) {
            const parsedNow = parseNow(nowRaw);
            const entry = parsedNow.entries.find((e) => e.id === ptrId && e.refs.length === 0);
            if (entry) {
              const r = removeSectionByHeading(nowRaw, new RegExp(`^###\\s+${escapeRegExp(ptrId)}(?:\\s*[｜|]|$)`));
              if (r.removed) {
                nowRaw = r.text;
                atomicWriteFile(nowFile, nowRaw);
                removedNowIds.push(ptrId);
              }
            }
          } else if (hotRaw) {
            const parsedHot = parseHot(hotRaw);
            const entry = parsedHot.entries.find((e) => e.id === ptrId && e.refs.length === 0);
            if (entry) {
              const r = removeSectionByHeading(hotRaw, new RegExp(`^###\\s+${escapeRegExp(ptrId)}(?:\\s*[｜|]|$)`));
              if (r.removed) {
                hotRaw = r.text;
                atomicWriteFile(hotFile, hotRaw);
                removedHotIds.push(ptrId);
              }
            }
          }
        }
      }
    }

    if (hotId) {
      const targetFile = /^N-\d+$/.test(hotId) ? nowFile : hotFile;
      const targetRaw = readSafe(targetFile);
      if (targetRaw) {
        const res = removeSectionByHeading(targetRaw, new RegExp(`^###\\s+${escapeRegExp(hotId)}(?:\\s*[｜|]|$)`));
        if (res.removed) {
          atomicWriteFile(targetFile, res.text);
          if (/^N-\d+$/.test(hotId)) removedNowIds.push(hotId);
          else removedHotIds.push(hotId);
        }
      }
    }

    if (!cardRemoved && removedHotIds.length === 0 && removedNowIds.length === 0) {
      throw new Error(`NOT_FOUND: 未找到要删除的记忆（cardId=${cardId || '-'}, hotId=${hotId || '-'}）`);
    }

    recordAuditLog(vaultRoot, 'forget', {
      cardId: cardId || null,
      removedHotIds,
      removedNowIds,
      reason,
      client,
    });

    return {
      cardRemoved,
      removedHotIds,
      removedNowIds,
      warnings,
      audit: auditVault(vaultRoot),
    };
  });
}

function replaceRefIdInSectionedFile(rawText, oldCardId, newCardId, newSummary, headingRegexFn, options = {}) {
  if (!rawText) return { text: rawText, updatedIds: [], warnings: [] };
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const updatedIds = [];
  const warnings = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const m = headingRegexFn(line);
    if (!m) {
      out.push(line);
      i += 1;
      continue;
    }

    const entryId = m[1];
    const parts = (m[2] ?? '').split(/[｜|]/).map((s) => s.trim()).filter(Boolean);
    const refsPartIdx = parts.findIndex((p) => /^refs\s*:/i.test(p));
    let refs = [];
    if (refsPartIdx >= 0) {
      refs = parts[refsPartIdx]
        .replace(/^refs\s*:\s*/i, '')
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }

    const body = [];
    let j = i + 1;
    while (j < lines.length && !lines[j].startsWith('### ') && !lines[j].startsWith('## ')) {
      body.push(lines[j]);
      j += 1;
    }

    if (refs.includes(oldCardId)) {
      const nextRefs = Array.from(new Set(refs.map((r) => (r === oldCardId ? newCardId : r))));
      parts[refsPartIdx] = `refs: ${nextRefs.join(', ')}`;
      out.push(`### ${entryId}｜${parts.join('｜')}`);
      const isSharedMultiRef = refs.length > 1;
      if (newSummary && (!isSharedMultiRef || options.explicitSummary)) {
        out.push(String(newSummary).trim(), '');
      } else {
        out.push(...body);
        if (isSharedMultiRef && !options.explicitSummary) {
          warnings.push(`条目 ${entryId} 关联多张事件卡，已仅更新 refs 指向 ${newCardId}，保留原合并正文`);
        }
      }
      updatedIds.push(entryId);
      i = j;
      continue;
    }

    out.push(line, ...body);
    i = j;
  }

  return {
    text: out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    updatedIds,
    warnings,
  };
}

/**
 * Supersede an outdated card: preserves old card as history (marked superseded), creates replacement card,
 * and updates referencing HOT.md / NOW.md pointers & summaries.
 */
export function supersedeCard(
  vaultRoot,
  { oldCardId, title, fact, source = '观点/决定迭代', client = 'unknown', tags = [], hotSummary, nowSummary, confirmedByUser = false, nowDate = new Date() } = {}
) {
  if (!confirmedByUser) {
    throw new Error('MANDATE_REQUIRED: 替代旧记忆卡需要用户明确确认（confirmedByUser: true）');
  }
  if (!oldCardId || !String(fact ?? '').trim()) {
    throw new Error('oldCardId 和 fact 不能为空');
  }
  const nowObj = normalizeNowDate(nowDate);
  const dataDir = resolveDataDir(vaultRoot);

  return withVaultLock(dataDir, () => {
    const eventsFile = path.join(dataDir, 'EVENTS.md');
    const hotFile = path.join(dataDir, 'HOT.md');
    const nowFile = path.join(dataDir, 'NOW.md');

    const eventsRaw = readSafe(eventsFile);
    if (!eventsRaw) throw new Error('未找到 EVENTS.md');
    const cards = parseEvents(eventsRaw);
    const oldCard = cards.find((c) => c.id === oldCardId);
    if (!oldCard) throw new Error(`NOT_FOUND: 未找到旧事件卡 ${oldCardId}`);
    if (oldCard.supersededBy || /已被.+替代/i.test(oldCard.status)) {
      throw new Error(`事件卡 ${oldCardId} 已被 ${oldCard.supersededBy || '新卡'} 替代，请基于最新卡片继续迭代`);
    }

    const today = formatDateYMD(nowObj);
    const newCardId = nextSequenceId(cards.map((c) => c.id), 'E', today);

    // Mark old card superseded in EVENTS.md
    const oldBlockLines = oldCard.fullBody.split('\n');
    let hasStatusLine = false;
    const markedBodyLines = oldBlockLines.map((line) => {
      if (/^[-*]\s*状态[：:]/.test(line.trim())) {
        hasStatusLine = true;
        return `- 状态：已被 ${newCardId} 替代`;
      }
      return line;
    });
    if (!hasStatusLine) {
      markedBodyLines.push(`- 状态：已被 ${newCardId} 替代`);
    }
    const updatedOldBlock = `## ${oldCard.id}｜${oldCard.title}\n${markedBodyLines.join('\n')}`;
    const replacedOld = replaceSectionByHeading(
      eventsRaw,
      new RegExp(`^##\\s+${escapeRegExp(oldCard.id)}(?:\\s*[｜|\\s]|$)`),
      updatedOldBlock
    );

    const warnings = [];
    const hotRes = replaceRefIdInSectionedFile(
      readSafe(hotFile),
      oldCardId,
      newCardId,
      hotSummary || fact,
      (line) => /^###\s+([A-Z]+-\d+)\s*(?:[｜|](.*))?$/.exec(line),
      { explicitSummary: Boolean(hotSummary) }
    );
    warnings.push(...hotRes.warnings);

    const nowRes = replaceRefIdInSectionedFile(
      readSafe(nowFile),
      oldCardId,
      newCardId,
      nowSummary || null,
      (line) => /^###\s+(N-\d+)\s*(?:[｜|](.*))?$/.exec(line),
      { explicitSummary: Boolean(nowSummary) }
    );
    warnings.push(...nowRes.warnings);

    // Legacy DSH pointer fallback: warn or update un-referenced HOT entries linked only via 结论指针
    let hotFinalText = hotRes.text;
    const updatedHotIds = [...hotRes.updatedIds];
    const otherActiveCards = cards.filter(
      (c) => c.id !== oldCardId && !c.supersededBy && !/已被.+替代/i.test(c.status)
    );
    for (const ptr of oldCard.pointers) {
      if (updatedHotIds.includes(ptr) || nowRes.updatedIds.includes(ptr)) continue;
      if (/^N-\d+$/.test(ptr)) {
        warnings.push(`旧近况指针 ${ptr} 未含 refs 标记，未自动覆写，请按需人工核对`);
        continue;
      }
      const parsedHot = parseHot(hotFinalText || readSafe(hotFile));
      const legacyEntry = parsedHot.entries.find((e) => e.id === ptr && e.refs.length === 0);
      if (legacyEntry) {
        const shared = otherActiveCards.some((c) => c.pointers.includes(ptr));
        if (!shared && hotSummary) {
          const up = upsertHotEntry(hotFinalText || readSafe(hotFile), {
            hotId: ptr,
            refs: [newCardId],
            summary: hotSummary,
          });
          hotFinalText = up.text;
          updatedHotIds.push(ptr);
        } else {
          warnings.push(`旧便签 ${ptr} 未挂 refs 标记（${shared ? '且被多卡共用' : '未提供 hotSummary'}），请人工核对正文是否需同步更新`);
        }
      }
    }

    const pointers = [...oldCard.pointers, ...updatedHotIds, ...nowRes.updatedIds];
    const newBlock = formatEventBlock({
      id: newCardId,
      title: title || `${oldCard.title}（更新）`,
      time: formatDateTimeLocal(nowObj),
      source,
      client,
      tags: tags.length ? tags : oldCard.tags,
      pointers: Array.from(new Set(pointers)),
      supersedes: oldCardId,
      fact,
    });
    atomicWriteFile(eventsFile, insertEventBlock(replacedOld.text, newBlock));
    if (updatedHotIds.length) atomicWriteFile(hotFile, hotFinalText);
    if (nowRes.updatedIds.length) atomicWriteFile(nowFile, nowRes.text);

    recordAuditLog(vaultRoot, 'supersede', {
      oldCardId,
      newCardId,
      updatedHotIds,
      updatedNowIds: nowRes.updatedIds,
      warnings,
      client,
    });

    return {
      oldCardId,
      newCardId,
      updatedHotIds,
      updatedNowIds: nowRes.updatedIds,
      warnings,
      audit: auditVault(vaultRoot, { nowDate: nowObj }),
    };
  });
}

/**
 * Archive (remove) an expired or completed entry from NOW.md, optionally recording a closure event card.
 */
export function archiveExpiredNow(vaultRoot, { nowId, promoteToEvent = false, note = '', client = 'unknown', nowDate = new Date() } = {}) {
  if (!nowId) throw new Error('nowId 不能为空');
  const nowObj = normalizeNowDate(nowDate);
  const dataDir = resolveDataDir(vaultRoot);

  return withVaultLock(dataDir, () => {
    const nowFile = path.join(dataDir, 'NOW.md');
    const nowRaw = readSafe(nowFile);
    if (!nowRaw) throw new Error('未找到 NOW.md');
    const parsed = parseNow(nowRaw, nowObj);
    const target = parsed.entries.find((e) => e.id === nowId);
    if (!target || target.isPlaceholder) {
      throw new Error(`NOT_FOUND: 未找到近况条目 ${nowId}`);
    }

    const res = removeSectionByHeading(nowRaw, new RegExp(`^###\\s+${escapeRegExp(nowId)}(?:\\s*[｜|]|$)`));
    atomicWriteFile(nowFile, res.text);

    let cardId = null;
    if (promoteToEvent) {
      const eventsFile = path.join(dataDir, 'EVENTS.md');
      const eventsRaw = readSafe(eventsFile) || TEMPLATE_EVENTS;
      const cards = parseEvents(eventsRaw);
      cardId = nextSequenceId(cards.map((c) => c.id), 'E', formatDateYMD(nowObj));
      const block = formatEventBlock({
        id: cardId,
        title: `近况归档：${target.cleanBody.slice(0, 24)}`,
        time: formatDateTimeLocal(nowObj),
        source: `NOW.md 归档（${nowId}）`,
        client,
        fact: note ? `${target.cleanBody}（归档备注：${note}）` : target.cleanBody,
      });
      atomicWriteFile(eventsFile, insertEventBlock(eventsRaw, block));
    }

    recordAuditLog(vaultRoot, 'archive-now', { nowId, cardId, client });
    return { nowId, archived: true, cardId };
  });
}
