import {
  appendRotatingJsonl,
  escapeRegExp,
  readSafe,
  stripHtmlComments,
} from '../fs-utils.mjs';
import { parseCandidates, parseEvents, parseHot, parseNow, VALID_SCOPES } from '../parser.mjs';
import { resolveLogFile } from '../paths.mjs';
import { TEMPLATE_EVENTS, TEMPLATE_HOT, TEMPLATE_NOW } from '../templates.mjs';

export function recordAuditLog(vaultRoot, action, details) {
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

export function escapeCell(val) {
  return String(val ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '｜')
    .trim();
}

export function nextSequenceId(existingIds, prefix, dateStr) {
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

export function nextHotOrNowId(existingIds, prefix) {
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

export function removeSectionByHeading(text, headingRegex) {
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

export function replaceSectionByHeading(text, headingRegex, newBlock) {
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

export function insertEventBlock(eventsText, block) {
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

export function sanitizeLineField(val, fallback = '') {
  const s = String(val ?? fallback).replace(/\r?\n/g, ' ').trim();
  return s || fallback;
}

export function formatEventBlock({ id, title, time, source, client, tags = [], pointers = [], status = 'active', supersedes = '', fact }) {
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

export const VALID_LAYERS = new Set(['EVENTS', 'HOT', 'NOW']);

export function normalizeNowDate(nowDate) {
  const d = nowDate instanceof Date ? nowDate : new Date(nowDate ?? Date.now());
  if (!Number.isFinite(d.getTime())) {
    throw new Error(`无效的日期时间参数：${String(nowDate)}`);
  }
  return d;
}

export function assertValidYMD(ymd, label = 'reviewBy') {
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

export function assertValidLayer(layer) {
  const upper = String(layer || 'EVENTS').trim().toUpperCase();
  if (!VALID_LAYERS.has(upper)) {
    throw new Error(`无效的 targetLayer：「${layer}」（只能是 EVENTS / HOT / NOW）`);
  }
  return upper;
}

export function upsertHotEntry(hotText, { hotId, scope, refs = [], summary }) {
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

export function upsertNowEntry(nowText, { nowId, reviewBy, refs = [], summary }) {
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

export function checkAutonomy({ autonomy, targetLayer, confirmedByUser, explicitUserRequest, actionLabel }) {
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

export function isVaultFilePlaceholderOnly(kind, text) {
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
