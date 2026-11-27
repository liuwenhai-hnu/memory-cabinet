import fs from 'node:fs';
import path from 'node:path';
import { auditVault } from './audit.mjs';
import { loadVaultConfig } from './config.mjs';
import {
  appendRotatingJsonl,
  atomicWriteFile,
  escapeRegExp,
  formatDateTimeLocal,
  formatDateYMD,
  readSafe,
  stripHtmlComments,
  withVaultLock,
} from './fs-utils.mjs';
import { parseCandidates, parseEvents, parseHot, parseNow, VALID_SCOPES } from './parser.mjs';
import { resolveDataDir, resolveLogFile, sanitizeDisplayPath } from './paths.mjs';
import {
  DEFAULT_CONFIG,
  TEMPLATE_CANDIDATES,
  TEMPLATE_EVENTS,
  TEMPLATE_HOT,
  TEMPLATE_MIGRATION,
  TEMPLATE_NOW,
  TEMPLATE_VAULT_GITIGNORE,
} from './templates.mjs';

function recordAuditLog(vaultRoot, action, details) {
  try {
    const file = resolveLogFile(vaultRoot, 'audit-log.jsonl');
    appendRotatingJsonl(file, {
      ts: new Date().toISOString(),
      action,
      ...details,
    });
  } catch {
    /* audit log failure shouldn't corrupt state after atomic file commit */
  }
}

function escapeCell(val) {
  return String(val ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '｜')
    .trim();
}

function nextSequenceId(existingIds, prefix, dateStr) {
  const re = new RegExp(`^${prefix}-${dateStr}-(\\d+)$`);
  let max = 0;
  for (const id of existingIds) {
    const m = re.exec(id);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  const next = max + 1;
  return `${prefix}-${dateStr}-${String(next).padStart(2, '0')}`;
}

function nextHotOrNowId(existingIds, prefix) {
  const re = new RegExp(`^${prefix}-(\\d+)$`);
  let max = 0;
  for (const id of existingIds) {
    const m = re.exec(id);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  return `${prefix}-${String(max + 1).padStart(2, '0')}`;
}

function removeSectionByHeading(text, headingRegex) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let skipping = false;
  let removed = false;
  const levelMatch = /^#+/.exec(headingRegex.source.replace(/^\^/, ''));
  const levelPrefix = levelMatch ? levelMatch[0] : '###';

  for (const line of lines) {
    if (headingRegex.test(line)) {
      skipping = true;
      removed = true;
      continue;
    }
    if (skipping) {
      if (line.startsWith(levelPrefix + ' ') || (levelPrefix === '###' && line.startsWith('## '))) {
        skipping = false;
      } else {
        continue;
      }
    }
    out.push(line);
  }
  return {
    text: out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    removed,
  };
}

function replaceSectionByHeading(text, headingRegex, newBlock) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let skipping = false;
  let replaced = false;
  const levelPrefix = headingRegex.source.includes('###') ? '###' : '##';

  for (const line of lines) {
    if (skipping) {
      if (line.startsWith(levelPrefix + ' ') || (levelPrefix === '###' && line.startsWith('## '))) {
        skipping = false;
      } else {
        continue;
      }
    }
    if (!replaced && headingRegex.test(line)) {
      out.push(...newBlock.trim().split('\n'));
      replaced = true;
      skipping = true;
      continue;
    }
    out.push(line);
  }
  return {
    text: out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    replaced,
  };
}

function insertEventBlock(eventsText, block) {
  const raw = (eventsText || TEMPLATE_EVENTS).replace(/\r\n/g, '\n');
  const marker = '\n## 格式约定';
  const idx = raw.indexOf(marker);
  if (idx >= 0) {
    const before = raw.slice(0, idx).trimEnd();
    const after = raw.slice(idx);
    return `${before}\n\n${block.trim()}\n${after.trimEnd()}\n`;
  }
  return `${raw.trimEnd()}\n\n${block.trim()}\n`;
}

function sanitizeLineField(val, fallback = '') {
  const s = String(val ?? fallback).replace(/\r?\n/g, ' ').trim();
  return s || fallback;
}

function formatEventBlock({ id, title, time, source, client, tags = [], pointers = [], status = 'active', supersedes = '', fact }) {
  const cleanTags = (Array.isArray(tags) ? tags : [])
    .map((t) => sanitizeLineField(t))
    .filter(Boolean);
  const cleanPointers = (Array.isArray(pointers) ? pointers : [])
    .map((p) => sanitizeLineField(p))
    .filter(Boolean);
  const lines = [
    `## ${sanitizeLineField(id)}｜${sanitizeLineField(title, '未命名事件')}`,
    `- 时间：${sanitizeLineField(time)}`,
    `- 出处：${sanitizeLineField(source, '对话记录')}`,
  ];
  if (client) lines.push(`- 来源端：${sanitizeLineField(client)}`);
  if (cleanTags.length) lines.push(`- 标签：${cleanTags.join(', ')}`);
  lines.push(`- 状态：${sanitizeLineField(status, 'active')}`);
  if (supersedes) lines.push(`- 替代自：${sanitizeLineField(supersedes)}`);
  lines.push(`- 事实：${sanitizeLineField(fact)}`);
  if (cleanPointers.length) lines.push(`- 结论指针：${cleanPointers.join(', ')}`);
  return lines.join('\n');
}

const VALID_LAYERS = new Set(['EVENTS', 'HOT', 'NOW']);

function normalizeNowDate(nowDate) {
  const d = nowDate instanceof Date ? nowDate : new Date(nowDate ?? Date.now());
  if (!Number.isFinite(d.getTime())) {
    throw new Error(`无效的日期时间参数：${String(nowDate)}`);
  }
  return d;
}

function assertValidYMD(ymd, label = 'reviewBy') {
  const s = String(ymd ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error(`${label} 必须是 YYYY-MM-DD 格式，收到：「${s}」`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (
    d.getUTCFullYear() !== Number(m[1]) ||
    d.getUTCMonth() + 1 !== Number(m[2]) ||
    d.getUTCDate() !== Number(m[3])
  ) {
    throw new Error(`${label} 不是有效日历日期：「${s}」`);
  }
  return s;
}

function assertValidLayer(layer) {
  const upper = String(layer || 'EVENTS').trim().toUpperCase();
  if (!VALID_LAYERS.has(upper)) {
    throw new Error(`无效的 targetLayer：「${layer}」（只能是 EVENTS / HOT / NOW）`);
  }
  return upper;
}

function upsertHotEntry(hotText, { hotId, scope, refs = [], summary }) {
  let text = (hotText || TEMPLATE_HOT).replace(/\r\n/g, '\n');
  const parsed = parseHot(text);
  const existingIds = parsed.entries.map((e) => e.id);
  let targetId = hotId ? String(hotId).trim() : '';
  if (targetId && !/^[A-Z]+-\d+$/.test(targetId)) {
    throw new Error(`无效的 hotId：「${targetId}」（应为类似 U-01 / M-01 格式）`);
  }
  if (!targetId) {
    const preferredPrefix = scope === 'main' ? 'M' : 'U';
    const placeholder = parsed.entries.find((e) => e.isPlaceholder && e.id.startsWith(`${preferredPrefix}-`));
    targetId = placeholder ? placeholder.id : nextHotOrNowId(existingIds, preferredPrefix);
  }
  const existing = parsed.entries.find((e) => e.id === targetId);
  const effectiveScopes = scope
    ? String(scope)
        .split(/[｜|]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : existing?.scopes?.length
      ? existing.scopes
      : [existing?.scope || 'all'];
  if (!effectiveScopes.length || !effectiveScopes.every((s) => VALID_SCOPES.has(s))) {
    throw new Error(`无效的可见范围：${effectiveScopes.join('｜')}（只能是 all / main / critical）`);
  }
  const mergedRefs = Array.from(new Set([...(existing?.refs ?? []), ...refs.filter(Boolean)]));
  const refPart = mergedRefs.length ? `｜refs: ${mergedRefs.join(', ')}` : '';
  const block = `### ${targetId}｜${effectiveScopes.join('｜')}${refPart}\n${String(summary).trim()}`;

  if (existing) {
    const res = replaceSectionByHeading(text, new RegExp(`^###\\s+${escapeRegExp(targetId)}(?:\\s*[｜|]|$)`), block);
    text = res.text;
  } else {
    text = `${text.trimEnd()}\n\n${block}\n`;
  }
  return { text, hotId: targetId };
}

function upsertNowEntry(nowText, { nowId, reviewBy, refs = [], summary }) {
  let text = (nowText || TEMPLATE_NOW).replace(/\r\n/g, '\n');
  const parsed = parseNow(text);
  // If N-01 is still only an empty template placeholder and caller didn't specify nowId, reuse N-01 cleanly
  let targetId = nowId ? String(nowId).trim() : '';
  if (targetId && !/^N-\d+$/.test(targetId)) {
    throw new Error(`无效的 nowId：「${targetId}」（应为类似 N-01 格式）`);
  }
  if (!targetId) {
    const n1 = parsed.entries.find((e) => e.id === 'N-01' && e.isPlaceholder);
    targetId = n1 ? 'N-01' : nextHotOrNowId(parsed.entries.map((e) => e.id), 'N');
  }
  const existing = parsed.entries.find((e) => e.id === targetId);
  const mergedRefs = Array.from(new Set([...(existing?.refs ?? []), ...refs.filter(Boolean)]));
  const meta = [`review_by: ${reviewBy}`, mergedRefs.length ? `refs: ${mergedRefs.join(', ')}` : ''].filter(Boolean);
  const block = `### ${targetId}｜${meta.join('｜')}\n${String(summary).trim()}`;

  if (existing) {
    const res = replaceSectionByHeading(text, new RegExp(`^###\\s+${escapeRegExp(targetId)}(?:\\s*[｜|]|$)`), block);
    text = res.text;
  } else {
    text = `${text.trimEnd()}\n\n${block}\n`;
  }
  return { text, nowId: targetId };
}

function checkAutonomy({ autonomy, targetLayer, confirmedByUser, explicitUserRequest, actionLabel }) {
  if (autonomy === 'auto') return;
  if (autonomy === 'semi-auto') {
    if (targetLayer === 'HOT' && !confirmedByUser && !explicitUserRequest) {
      throw new Error(`MANDATE_REQUIRED: 当前为半自动档，修改长期便签（HOT.md）仍需用户确认（confirmedByUser: true）`);
    }
    return;
  }
  // conservative (default Tier 1)
  if (!confirmedByUser && !explicitUserRequest) {
    throw new Error(
      `MANDATE_REQUIRED: 当前为保守试用档（Tier 1），${actionLabel}需要用户明确点头（confirmedByUser: true 或 explicitUserRequest: true），请先写入 CANDIDATES.md 候选区等待确认。`
    );
  }
}

function isVaultFilePlaceholderOnly(kind, text) {
  if (!text || !text.trim()) return true;
  if (kind === 'HOT.md') {
    const parsed = parseHot(text);
    return parsed.entries.every((e) => e.isPlaceholder) && stripHtmlComments(text).replace(/^#.*$|^>.*$/gm, '').trim().length === 0;
  }
  if (kind === 'NOW.md') {
    const parsed = parseNow(text);
    return parsed.entries.every((e) => e.isPlaceholder);
  }
  if (kind === 'EVENTS.md') {
    return parseEvents(text).length === 0;
  }
  if (kind === 'CANDIDATES.md') {
    return parseCandidates(text).length === 0;
  }
  return false;
}

/**
 * Initialize a clean empty memory vault room at vaultRoot.
 * Never overwrites existing files unless force === true.
 */
export function initVault(vaultRoot, { force = false } = {}) {
  const dataDir = resolveDataDir(vaultRoot);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'archive'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true });

  const files = [
    ['HOT.md', TEMPLATE_HOT],
    ['NOW.md', TEMPLATE_NOW],
    ['EVENTS.md', TEMPLATE_EVENTS],
    ['CANDIDATES.md', TEMPLATE_CANDIDATES],
    ['config.json', JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n'],
    ['.gitignore', TEMPLATE_VAULT_GITIGNORE],
    ['MIGRATION.md', TEMPLATE_MIGRATION],
  ];

  const created = [];
  const skipped = [];
  for (const [name, content] of files) {
    const dest = path.join(dataDir, name);
    if (!force && fs.existsSync(dest)) {
      skipped.push(name);
      continue;
    }
    atomicWriteFile(dest, content);
    created.push(name);
  }

  recordAuditLog(vaultRoot, 'init', { created, skipped });
  return {
    root: sanitizeDisplayPath(dataDir),
    absRoot: dataDir,
    created,
    skipped,
  };
}

/**
 * Propose a candidate memory into CANDIDATES.md (safe default for unconfirmed observations).
 */
export function proposeCandidate(
  vaultRoot,
  {
    observation,
    source = '对话观察',
    client = 'unknown',
    targetLayer = 'EVENTS',
    advice = '待本人确认是否晋升',
    allowDuplicate = false,
    nowDate = new Date(),
  } = {}
) {
  if (!String(observation ?? '').trim()) {
    throw new Error('observation 不能为空');
  }
  const layer = assertValidLayer(targetLayer);
  const nowObj = normalizeNowDate(nowDate);
  const dataDir = resolveDataDir(vaultRoot);
  return withVaultLock(dataDir, () => {
    const candFile = path.join(dataDir, 'CANDIDATES.md');
    const raw = (readSafe(candFile) || TEMPLATE_CANDIDATES).replace(/\r\n/g, '\n');
    const existing = parseCandidates(raw, { nowDate: nowObj });

    const normNew = escapeCell(observation).toLowerCase().replace(/\s+/g, '');
    if (!allowDuplicate) {
      const dup = existing.find((r) => {
        const normOld = r.observation.toLowerCase().replace(/\s+/g, '');
        return normOld === normNew && (r.isPending || /驳回|拒绝|drop|reject/i.test(r.status));
      });
      if (dup) {
        return {
          duplicate: true,
          candidateId: dup.id,
          status: dup.status,
          message: `候选区已有相同记录 ${dup.id}（状态：${dup.status}），已跳过重复提议`,
          file: sanitizeDisplayPath(candFile),
        };
      }
    }

    const today = formatDateYMD(nowObj);
    const id = nextSequenceId(existing.map((r) => r.id), 'C', today);

    const has7Cols = /\|\s*建议层\s*\|/.test(raw);
    const srcLabel = client && client !== 'unknown' ? `${escapeCell(source)}（${escapeCell(client)}）` : escapeCell(source);
    const rowLine = has7Cols
      ? `| ${id} | ${today} | ${escapeCell(observation)} | ${srcLabel} | ${layer} | ${escapeCell(advice)} | 待确认 |`
      : `| ${id} | ${today} | ${escapeCell(observation)} | ${srcLabel} | ${escapeCell(advice)} | 待确认 |`;

    const lines = raw.split('\n');
    let insertAt = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].trim().startsWith('|')) {
        insertAt = i;
      } else if (insertAt >= 0 && lines[i].trim() === '') {
        break;
      }
    }
    if (insertAt >= 0) {
      lines.splice(insertAt + 1, 0, rowLine);
    } else {
      lines.push('', rowLine);
    }
    atomicWriteFile(candFile, lines.join('\n').trimEnd() + '\n');
    recordAuditLog(vaultRoot, 'propose', { candidateId: id, targetLayer: layer, client });
    return { duplicate: false, candidateId: id, date: today, targetLayer: layer, status: '待确认', file: sanitizeDisplayPath(candFile) };
  });
}

function updateCandidateRowStatus(rawText, candidateId, newStatus) {
  const lines = String(rawText ?? '').replace(/\r\n/g, '\n').split('\n');
  let found = false;
  const updated = lines.map((line) => {
    const t = line.trim();
    if (!t.startsWith('|')) return line;
    const cells = t.split('|').slice(1, -1).map((c) => c.trim());
    if (cells[0] !== candidateId) return line;
    found = true;
    cells[cells.length - 1] = escapeCell(newStatus);
    return `| ${cells.join(' | ')} |`;
  });
  return { text: updated.join('\n').trimEnd() + '\n', found };
}

/**
 * Promote a pending candidate into EVENTS.md (and optionally HOT.md or NOW.md).
 */
export function promoteCandidate(
  vaultRoot,
  {
    candidateId,
    title,
    fact,
    source,
    client = 'unknown',
    tags = [],
    targetLayer,
    hotId,
    scope,
    hotSummary,
    nowId,
    nowSummary,
    reviewBy,
    confirmedByUser = false,
    nowDate = new Date(),
  } = {}
) {
  if (!candidateId) throw new Error('candidateId 不能为空');
  const nowObj = normalizeNowDate(nowDate);
  const dataDir = resolveDataDir(vaultRoot);
  const cfg = loadVaultConfig(vaultRoot);

  return withVaultLock(dataDir, () => {
    const candFile = path.join(dataDir, 'CANDIDATES.md');
    const eventsFile = path.join(dataDir, 'EVENTS.md');
    const hotFile = path.join(dataDir, 'HOT.md');
    const nowFile = path.join(dataDir, 'NOW.md');

    const candRaw = readSafe(candFile);
    if (!candRaw) throw new Error(`未找到 CANDIDATES.md`);
    const rows = parseCandidates(candRaw, { nowDate: nowObj });
    const row = rows.find((r) => r.id === candidateId);
    if (!row) throw new Error(`NOT_FOUND: 未找到候选 ${candidateId}`);
    if (!row.isPending) throw new Error(`候选 ${candidateId} 当前状态为「${row.status}」，不能重复晋升`);

    const layer = assertValidLayer(targetLayer || row.targetLayer || 'EVENTS');
    const touchesHot = layer === 'HOT' || Boolean(hotSummary);

    checkAutonomy({
      autonomy: cfg.autonomy,
      targetLayer: touchesHot ? 'HOT' : layer,
      confirmedByUser,
      explicitUserRequest: false,
      actionLabel: '晋升候选记忆',
    });

    const today = formatDateYMD(nowObj);
    const eventsRaw = readSafe(eventsFile) || TEMPLATE_EVENTS;
    const existingCards = parseEvents(eventsRaw);
    const cardId = nextSequenceId(existingCards.map((c) => c.id), 'E', today);

    // Prepare HOT and NOW updates first (validates scope/IDs/reviewBy before any disk write)
    const pointers = [];
    let hotRes = null;
    let nowRes = null;

    if (touchesHot) {
      const summary = hotSummary || fact || row.observation;
      hotRes = upsertHotEntry(readSafe(hotFile), { hotId, scope, refs: [cardId], summary });
      pointers.push(hotRes.hotId);
    }

    if (layer === 'NOW' || nowSummary) {
      const dueDate = reviewBy
        ? assertValidYMD(reviewBy, 'reviewBy')
        : formatDateYMD(new Date(nowObj.getTime() + cfg.defaultNowDays * 86400000));
      const summary = nowSummary || fact || row.observation;
      nowRes = upsertNowEntry(readSafe(nowFile), { nowId, reviewBy: dueDate, refs: [cardId], summary });
      pointers.push(nowRes.nowId);
    }

    // Write authoritative EVENTS card first so HOT/NOW refs never dangle on partial failure
    const block = formatEventBlock({
      id: cardId,
      title: title || row.observation.slice(0, 32),
      time: formatDateTimeLocal(nowObj),
      source: source || row.source || `候选晋升 ${candidateId}`,
      client,
      tags,
      pointers,
      fact: fact || row.observation,
    });
    atomicWriteFile(eventsFile, insertEventBlock(eventsRaw, block));
    if (hotRes) atomicWriteFile(hotFile, hotRes.text);
    if (nowRes) atomicWriteFile(nowFile, nowRes.text);

    const candUpdate = updateCandidateRowStatus(candRaw, candidateId, `已晋升 ${cardId}`);
    atomicWriteFile(candFile, candUpdate.text);

    recordAuditLog(vaultRoot, 'promote', { candidateId, cardId, hotId: hotRes?.hotId ?? null, nowId: nowRes?.nowId ?? null, client });
    return {
      candidateId,
      cardId,
      hotId: hotRes?.hotId ?? null,
      nowId: nowRes?.nowId ?? null,
      audit: auditVault(vaultRoot, { nowDate: nowObj }),
    };
  });
}

/**
 * Reject a pending candidate while keeping a trace row so other AIs won't re-propose it.
 */
export function rejectCandidate(vaultRoot, { candidateId, reason = '暂不纳入长期记忆', client = 'unknown', nowDate = new Date() } = {}) {
  if (!candidateId) throw new Error('candidateId 不能为空');
  const dataDir = resolveDataDir(vaultRoot);
  return withVaultLock(dataDir, () => {
    const candFile = path.join(dataDir, 'CANDIDATES.md');
    const raw = readSafe(candFile);
    if (!raw) throw new Error('未找到 CANDIDATES.md');
    const rows = parseCandidates(raw, { nowDate });
    const row = rows.find((r) => r.id === candidateId);
    if (!row) throw new Error(`NOT_FOUND: 未找到候选 ${candidateId}`);
    const status = reason ? `已驳回（${escapeCell(reason)}）` : '已驳回';
    const res = updateCandidateRowStatus(raw, candidateId, status);
    atomicWriteFile(candFile, res.text);
    recordAuditLog(vaultRoot, 'reject', { candidateId, reason, client });
    return { candidateId, status };
  });
}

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

/**
 * Update autonomy tier in config.json (conservative | semi-auto | auto).
 */
export function setAutonomyTier(vaultRoot, tier) {
  if (!['conservative', 'semi-auto', 'auto'].includes(tier)) {
    throw new Error(`无效档位：${tier}（可选 conservative / semi-auto / auto）`);
  }
  const dataDir = resolveDataDir(vaultRoot);
  return withVaultLock(dataDir, () => {
    const cfgFile = path.join(dataDir, 'config.json');
    const cfg = loadVaultConfig(vaultRoot);
    cfg.autonomy = tier;
    atomicWriteFile(cfgFile, JSON.stringify(cfg, null, 2) + '\n');
    recordAuditLog(vaultRoot, 'set-autonomy', { autonomy: tier });
    return cfg;
  });
}

/**
 * Safely migrate existing DSH memory files into the unified vault.
 * Creates .bak backups if destination already contains non-placeholder data.
 */
export function migrateFromDsh(vaultRoot, { fromDir, force = false } = {}) {
  if (!fromDir || !String(fromDir).trim()) {
    throw new Error('请通过 --from 指定旧 DSH 工作区或 memory/ 目录路径');
  }
  const absFrom = path.resolve(fromDir);
  const srcDir =
    fs.existsSync(path.join(absFrom, 'HOT.md')) || fs.existsSync(path.join(absFrom, 'EVENTS.md'))
      ? absFrom
      : path.join(absFrom, 'memory');

  if (!fs.existsSync(srcDir)) {
    throw new Error(`未在 ${fromDir} 找到 HOT.md 或 memory/ 目录`);
  }

  const destDir = resolveDataDir(vaultRoot);
  if (path.resolve(srcDir) === path.resolve(destDir)) {
    throw new Error('源目录与目标记忆柜目录相同，无需迁移');
  }

  // Ensure destination room is initialized first
  initVault(vaultRoot, { force: false });

  return withVaultLock(destDir, () => {
    const filesToCopy = ['HOT.md', 'NOW.md', 'EVENTS.md', 'CANDIDATES.md', 'S0_HANDOFF.md'];
    const copied = [];
    const backedUp = [];
    const skipped = [];

    // Pre-check non-placeholder conflicts before writing anything
    if (!force) {
      const conflicts = [];
      for (const name of filesToCopy) {
        const srcFile = path.join(srcDir, name);
        const destFile = path.join(destDir, name);
        if (!fs.existsSync(srcFile) || !fs.existsSync(destFile)) continue;
        const destText = readSafe(destFile);
        if (!isVaultFilePlaceholderOnly(name, destText)) {
          conflicts.push(name);
        }
      }
      if (conflicts.length > 0) {
        throw new Error(
          `目标记忆柜以下文件已包含真实数据（${conflicts.join(', ')}）。如确认覆盖并先备份旧文件，请加 --force`
        );
      }
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    for (const name of filesToCopy) {
      const srcFile = path.join(srcDir, name);
      if (!fs.existsSync(srcFile)) {
        skipped.push(name);
        continue;
      }
      const destFile = path.join(destDir, name);
      if (fs.existsSync(destFile) && !isVaultFilePlaceholderOnly(name, readSafe(destFile))) {
        const bakFile = `${destFile}.bak.${stamp}`;
        atomicWriteFile(bakFile, readSafe(destFile));
        backedUp.push(path.basename(bakFile));
      }
      atomicWriteFile(destFile, readSafe(srcFile));
      copied.push(name);
    }

    // Copy archive/ files if present
    const srcArchive = path.join(srcDir, 'archive');
    const copiedArchive = [];
    const copyFileIntoArchive = (sPath, relArchivePath) => {
      const dPath = path.join(destDir, 'archive', relArchivePath);
      if (!fs.existsSync(dPath) || force) {
        fs.mkdirSync(path.dirname(dPath), { recursive: true });
        fs.copyFileSync(sPath, dPath);
        copiedArchive.push(relArchivePath.replaceAll('\\', '/'));
      }
    };
    if (fs.existsSync(srcArchive) && fs.statSync(srcArchive).isDirectory()) {
      const walkCopy = (curSrc, relPrefix) => {
        for (const entry of fs.readdirSync(curSrc, { withFileTypes: true })) {
          const sPath = path.join(curSrc, entry.name);
          const rPath = relPrefix ? path.join(relPrefix, entry.name) : entry.name;
          if (entry.isDirectory()) {
            walkCopy(sPath, rPath);
          } else {
            copyFileIntoArchive(sPath, rPath);
          }
        }
      };
      walkCopy(srcArchive, '');
    }

    // Preserve extra legacy DSH files (e.g. CORE.md, CONFLICTS.md, INDEX.md, PROFILE.md) in archive/dsh-legacy/
    const coreSet = new Set([...filesToCopy, 'config.json', 'MIGRATION.md']);
    const skipDirs = new Set(['archive', 'logs', 'runtime', 'node_modules', 'backups', 'exports']);
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.isDirectory()) {
        if (entry.isDirectory() && skipDirs.has(entry.name)) continue;
        continue;
      }
      if (coreSet.has(entry.name)) continue;
      copyFileIntoArchive(path.join(srcDir, entry.name), path.join('dsh-legacy', 'memory', entry.name));
    }
    if (path.resolve(absFrom) !== path.resolve(srcDir)) {
      for (const entry of fs.readdirSync(absFrom, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.isDirectory()) continue;
        if (!/\.(md|txt|json|jsonl)$/i.test(entry.name)) continue;
        copyFileIntoArchive(path.join(absFrom, entry.name), path.join('dsh-legacy', entry.name));
      }
    }

    recordAuditLog(vaultRoot, 'migrate', {
      from: sanitizeDisplayPath(srcDir),
      copied,
      copiedArchive,
      backedUp,
    });

    return {
      from: sanitizeDisplayPath(srcDir),
      to: sanitizeDisplayPath(destDir),
      copied,
      copiedArchive,
      backedUp,
      skipped,
      audit: auditVault(vaultRoot),
    };
  });
}
