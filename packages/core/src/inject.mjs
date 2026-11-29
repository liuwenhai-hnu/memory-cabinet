import fs from 'node:fs';
import path from 'node:path';
import { auditVault } from './audit.mjs';
import { loadVaultConfig } from './config.mjs';
import { appendRotatingJsonl, clipCodepoints, readSafe } from './fs-utils.mjs';
import { filterHotByScope, parseHandoff, parseNow } from './parser.mjs';
import { resolveDataDir, resolveHandoffPath, resolveLogFile } from './paths.mjs';
import { readRecentChats } from './sync.mjs';

/**
 * Build scope-filtered context injection payload for SessionStart / systemPrompt / MCP boot.
 * Returns { body, hasContent, hotChars, nowChars, handoffChars, recentChatsCount, alerts }.
 * Writes ZERO logs when no real non-placeholder content exists.
 */
export function buildInjectPayload({
  vaultRoot,
  projectDir,
  scopes = ['all', 'main', 'critical'],
  maxHotChars,
  maxNowChars,
  maxHandoffChars,
  handoffSections = ['下一步', '卡外说明'],
  log = true,
  client = 'unknown',
  nowDate = new Date(),
  includeAuditReminder = true,
  includeRecentChats = false,
  maxRecentChats = 5,
  maxRecentChatsChars = 480,
} = {}) {
  const cfg = loadVaultConfig(vaultRoot);
  const hotLimit = Number.isFinite(maxHotChars) && maxHotChars > 0 ? maxHotChars : cfg.maxHotChars;
  const nowLimit = Number.isFinite(maxNowChars) && maxNowChars > 0 ? maxNowChars : cfg.maxNowChars;
  const handLimit = Number.isFinite(maxHandoffChars) && maxHandoffChars > 0 ? maxHandoffChars : cfg.maxHandoffChars;

  const dataDir = resolveDataDir(vaultRoot);
  const hotRaw = readSafe(path.join(dataDir, 'HOT.md'));
  const nowRaw = readSafe(path.join(dataDir, 'NOW.md'));
  const handoffPath = resolveHandoffPath({ projectDir, vaultRoot });
  const handoffRaw = handoffPath ? readSafe(handoffPath) : '';

  const filteredHot = filterHotByScope(hotRaw, scopes);
  const hot = clipCodepoints(filteredHot, hotLimit);

  const nowParsed = parseNow(nowRaw, nowDate);
  const now = clipCodepoints(nowParsed.activeText, nowLimit);

  const hand = clipCodepoints(parseHandoff(handoffRaw, handoffSections), handLimit);

  const parts = [];
  if (hot) parts.push(`【记忆柜·便签】\n${hot}`);
  if (now) parts.push(`【记忆柜·近况】\n${now}`);
  if (hand) parts.push(`【记忆柜·交接】\n${hand}`);

  const alerts = [];
  if (includeAuditReminder && Array.isArray(scopes) && scopes.includes('main') && fs.existsSync(dataDir)) {
    const audit = auditVault(vaultRoot, { nowDate });
    if (audit.staleCandidates.length > 0) {
      alerts.push(`${audit.staleCandidates.length} 条候选超 ${cfg.candidateStaleDays} 天待裁决`);
    }
    if (audit.expiredNow.length > 0) {
      alerts.push(`${audit.expiredNow.length} 条近况已到期`);
    }
    if (audit.danglingRefs.length > 0) {
      alerts.push(`${audit.danglingRefs.length} 处便签引用悬空`);
    }
  }

  // Never inject reminders alone into an empty unpopulated vault
  if (!parts.length) {
    return {
      body: '',
      hasContent: false,
      hotChars: 0,
      nowChars: 0,
      handoffChars: 0,
      recentChatsCount: 0,
      alerts,
    };
  }

  let recentChatsCount = 0;
  if (includeRecentChats && Array.isArray(scopes) && scopes.includes('main') && maxRecentChats > 0) {
    const recent = readRecentChats(vaultRoot, { limit: maxRecentChats });
    if (recent.length > 0) {
      recentChatsCount = recent.length;
      const lines = recent.map((r) => `- ${r.date || '近期'} [${r.client}] ${r.title}`);
      const recentBlock = clipCodepoints(
        `（以下为近期在其他端聊过的主题目录，用户提到相关近事时可直接调用 memory_brief 查找详情，无需等用户提醒）\n${lines.join('\n')}`,
        maxRecentChatsChars
      );
      parts.push(`【记忆柜·近期跨端对话】\n${recentBlock}`);
    }
  }

  if (alerts.length > 0) {
    parts.push(`【记忆柜·巡检提醒】${alerts.join('；')}（可说「打开记忆柜检查一下」）`);
  }

  const body = parts.join('\n\n');
  if (log) {
    try {
      const logFile = resolveLogFile(vaultRoot, 'inject-log.jsonl');
      appendRotatingJsonl(logFile, {
        ts: new Date(nowDate).toISOString(),
        event: 'inject',
        client,
        bytes: Buffer.byteLength(body, 'utf8'),
        scopes: [...scopes],
      });
    } catch {
      /* logging must never break injection */
    }
  }

  return {
    body,
    hasContent: true,
    hotChars: hot.length,
    nowChars: now.length,
    handoffChars: hand.length,
    recentChatsCount,
    alerts,
  };
}
