import fs from 'node:fs';
import path from 'node:path';
import { loadVaultConfig } from './config.mjs';
import { readSafe, stripHtmlComments } from './fs-utils.mjs';
import { parseCandidates, parseEvents, parseHot, parseNow, VALID_SCOPES } from './parser.mjs';
import { resolveDataDir, sanitizeDisplayPath } from './paths.mjs';

/**
 * Audit vault consistency:
 * - HOT.md existence, codepoint budget, format, scopes, duplicate IDs
 * - Bidirectional pointer integrity between HOT/NOW refs and EVENTS.md cards
 * - Stale pending candidates (> candidateStaleDays)
 * - Expired NOW.md entries
 */
export function auditVault(vaultRoot, { limitHotChars, staleDays, nowDate = new Date() } = {}) {
  const dataDir = resolveDataDir(vaultRoot);
  const cfg = loadVaultConfig(vaultRoot);
  const maxHotChars = Number.isFinite(limitHotChars) && limitHotChars > 0 ? limitHotChars : cfg.maxHotChars;
  const maxStaleDays = Number.isFinite(staleDays) && staleDays >= 0 ? staleDays : cfg.candidateStaleDays;

  const errors = [];
  const warnings = [];
  const danglingRefs = [];

  const hotFile = path.join(dataDir, 'HOT.md');
  const nowFile = path.join(dataDir, 'NOW.md');
  const eventsFile = path.join(dataDir, 'EVENTS.md');
  const candFile = path.join(dataDir, 'CANDIDATES.md');

  const hotText = readSafe(hotFile);
  const nowText = readSafe(nowFile);
  const eventsText = readSafe(eventsFile);
  const candText = readSafe(candFile);

  if (!fs.existsSync(hotFile)) {
    errors.push(`缺少 ${sanitizeDisplayPath(hotFile)}`);
  }

  const hotParsed = parseHot(hotText);
  const nowParsed = parseNow(nowText, nowDate);
  const eventCards = parseEvents(eventsText);
  const candRows = parseCandidates(candText, { nowDate, staleDays: maxStaleDays });

  const realHotEntries = hotParsed.entries.filter((e) => !e.isPlaceholder);
  const legacyProse = !hotParsed.entries.length
    ? stripHtmlComments(hotText)
        .split('\n')
        .filter((l) => l.trim() && !/^#\s+/.test(l) && !/^>\s*/.test(l))
        .join('\n')
        .trim()
    : '';
  const effectiveHotText = realHotEntries.length
    ? realHotEntries
        .map((e) => `### ${e.id}｜${e.scope}${e.refs.length ? `｜refs: ${e.refs.join(', ')}` : ''}\n${e.cleanBody}`)
        .join('\n\n')
    : legacyProse;
  const hotCleanLength = Array.from(effectiveHotText).length;
  if (hotText && hotCleanLength > maxHotChars) {
    errors.push(`便签（有效内容）${hotCleanLength} 字，超过上限 ${maxHotChars}`);
  }

  // Check HOT entry structure, scopes, duplicate IDs
  const seenHotIds = new Set();
  const validHotIds = new Set();
  const validNowIds = new Set(nowParsed.entries.filter((e) => !e.isPlaceholder).map((e) => e.id));

  if (fs.existsSync(hotFile) && !hotParsed.entries.length) {
    if (legacyProse) {
      warnings.push('HOT.md 未使用「### U-01｜all」分段格式，将按全端可见文本处理');
    } else if (stripHtmlComments(hotText).trim()) {
      warnings.push('HOT.md 当前为空白便签（暂无条目）');
    }
  }

  for (const e of hotParsed.entries) {
    const rawTokens = String(e.heading || '')
      .replace(/^###\s+[A-Z]+-\d+\s*/, '')
      .split(/[｜|]/)
      .map((s) => s.trim())
      .filter((s) => s && !/^refs\s*:/i.test(s));
    const checkScopes = rawTokens.length ? rawTokens : [e.scope];
    const invalidScope = checkScopes.find((s) => !VALID_SCOPES.has(s));
    if (invalidScope !== undefined) {
      errors.push(`HOT.md 条目 ${e.id} 的可见范围无效：「${invalidScope || '空'}」（只能是 all / main / critical）`);
    }
    if (seenHotIds.has(e.id)) {
      errors.push(`HOT.md 条目编号重复：${e.id}`);
    }
    seenHotIds.add(e.id);
    if (!e.isPlaceholder) validHotIds.add(e.id);
  }

  // Cross-file pointer checks
  const eventMap = new Map(eventCards.map((c) => [c.id, c]));
  for (const e of hotParsed.entries) {
    if (e.isPlaceholder) continue;
    for (const refId of e.refs) {
      if (!eventMap.has(refId)) {
        const msg = `便签 ${e.id} 引用了不存在的事件卡 ${refId}（悬空指针，请修复或清理）`;
        errors.push(msg);
        danglingRefs.push({ source: `HOT:${e.id}`, missingTarget: refId });
      }
    }
  }
  for (const n of nowParsed.entries) {
    if (n.isPlaceholder) continue;
    for (const refId of n.refs) {
      if (!eventMap.has(refId)) {
        const msg = `近况 ${n.id} 引用了不存在的事件卡 ${refId}（悬空指针）`;
        errors.push(msg);
        danglingRefs.push({ source: `NOW:${n.id}`, missingTarget: refId });
      }
    }
  }
  for (const c of eventCards) {
    if (c.supersededBy && !eventMap.has(c.supersededBy)) {
      warnings.push(`事件卡 ${c.id} 标注已被 ${c.supersededBy} 替代，但后者已不存在`);
    }
    const isSuperseded = Boolean(c.supersededBy) || /已被.+替代/i.test(c.status);
    if (isSuperseded) continue;
    for (const ptr of c.pointers) {
      if (!validHotIds.has(ptr) && !validNowIds.has(ptr) && !seenHotIds.has(ptr)) {
        warnings.push(`事件卡 ${c.id} 的结论指针 ${ptr} 在 HOT.md / NOW.md 中未找到对应条目`);
      }
    }
  }

  // Stale candidates & expired NOW items
  const pendingCandidates = candRows.filter((r) => r.isPending);
  const staleCandidates = pendingCandidates.filter((r) => r.isStale);
  if (staleCandidates.length > 0) {
    warnings.push(
      `CANDIDATES.md 有 ${staleCandidates.length} 条超过 ${maxStaleDays} 天未裁决的候选（${staleCandidates.map((c) => c.id).join(', ')}）`
    );
  }

  const expiredNow = nowParsed.expiredEntries;
  if (expiredNow.length > 0) {
    warnings.push(
      `NOW.md 有 ${expiredNow.length} 条已到复核期的近况（${expiredNow.map((n) => n.id).join(', ')}），请确认归档或续期`
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    danglingRefs,
    staleCandidates,
    expiredNow,
    stats: {
      hotChars: hotCleanLength,
      hotLimit: maxHotChars,
      hotEntries: hotParsed.entries.filter((e) => !e.isPlaceholder).length,
      hotPlaceholders: hotParsed.entries.filter((e) => e.isPlaceholder).length,
      nowActive: nowParsed.activeEntries.length,
      nowExpired: expiredNow.length,
      eventCards: eventCards.length,
      pendingCandidates: pendingCandidates.length,
      staleCandidates: staleCandidates.length,
    },
  };
}
