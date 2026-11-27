import path from 'node:path';
import { auditVault } from '../audit.mjs';
import { loadVaultConfig } from '../config.mjs';
import {
  atomicWriteFile,
  formatDateTimeLocal,
  formatDateYMD,
  readSafe,
  withVaultLock,
} from '../fs-utils.mjs';
import { parseCandidates, parseEvents } from '../parser.mjs';
import { resolveDataDir, sanitizeDisplayPath } from '../paths.mjs';
import { TEMPLATE_CANDIDATES, TEMPLATE_EVENTS } from '../templates.mjs';
import {
  assertValidLayer,
  assertValidYMD,
  checkAutonomy,
  escapeCell,
  formatEventBlock,
  insertEventBlock,
  nextSequenceId,
  normalizeNowDate,
  recordAuditLog,
  upsertHotEntry,
  upsertNowEntry,
} from './helpers.mjs';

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
