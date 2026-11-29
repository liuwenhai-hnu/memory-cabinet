import fs from 'node:fs';
import path from 'node:path';
import { auditVault } from './audit.mjs';
import { loadVaultConfig } from './config.mjs';
import { clipCodepoints, readSafe, stripHtmlComments } from './fs-utils.mjs';
import { parseCandidates, parseEvents, parseHot, parseJsonlLog, parseNow } from './parser.mjs';
import { resolveDataDir, resolveHandoffPath, resolveLogFile, sanitizeDisplayPath } from './paths.mjs';

const ARCHIVE_LABELS = {
  '(root)': '专题归档文档',
  conversations: '跨端对话原文',
  'chat-history': '历史聊天记录',
  'chatgpt-export': 'ChatGPT 导出原文',
  'dsh-legacy': '旧 DSH 原件与索引',
};

function scanArchiveStats(dataDir) {
  const archiveDir = path.join(dataDir, 'archive');
  if (!fs.existsSync(archiveDir)) {
    return { totalFiles: 0, totalBytes: 0, groups: [] };
  }
  let totalFiles = 0;
  let totalBytes = 0;
  const groupMap = new Map();
  const walk = (dir, topGroup) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, topGroup || entry.name);
      } else {
        let size = 0;
        try {
          size = fs.statSync(full).size;
        } catch {
          size = 0;
        }
        const gKey = topGroup || '(root)';
        totalFiles += 1;
        totalBytes += size;
        const cur = groupMap.get(gKey) || { name: gKey, label: ARCHIVE_LABELS[gKey] || gKey, files: 0, bytes: 0 };
        cur.files += 1;
        cur.bytes += size;
        groupMap.set(gKey, cur);
      }
    }
  };
  try {
    walk(archiveDir, '');
  } catch {
    /* ignore unreadable subdirs */
  }
  const groups = Array.from(groupMap.values()).sort((a, b) => b.bytes - a.bytes || b.files - a.files);
  return { totalFiles, totalBytes, groups };
}

/**
 * Strictly read-only overview snapshot for Web UI, Antigravity sidecar, Codex MCP UI, and DSH panel.
 * Writes ZERO bytes to disk.
 */
export function buildOverview(
  vaultRoot,
  { projectDir, maxCards = 100, maxCardChars = 1500, maxLogRows = 50, query = '', nowDate = new Date() } = {}
) {
  const dataDir = resolveDataDir(vaultRoot);
  const exists = fs.existsSync(dataDir) && (
    fs.existsSync(path.join(dataDir, 'HOT.md')) ||
    fs.existsSync(path.join(dataDir, 'EVENTS.md')) ||
    fs.existsSync(path.join(dataDir, 'CANDIDATES.md')) ||
    fs.existsSync(path.join(dataDir, 'NOW.md'))
  );

  const cfg = loadVaultConfig(vaultRoot);
  const hotRaw = readSafe(path.join(dataDir, 'HOT.md'));
  const nowRaw = readSafe(path.join(dataDir, 'NOW.md'));
  const eventsRaw = readSafe(path.join(dataDir, 'EVENTS.md'));
  const candRaw = readSafe(path.join(dataDir, 'CANDIDATES.md'));
  const handoffPath = resolveHandoffPath({ projectDir, vaultRoot });
  const handoffRaw = handoffPath ? readSafe(handoffPath) : '';

  const injectLogRaw = readSafe(resolveLogFile(vaultRoot, 'inject-log.jsonl'));
  const auditLogRaw = readSafe(resolveLogFile(vaultRoot, 'audit-log.jsonl'));

  const hotParsed = parseHot(hotRaw);
  const realHotEntries = hotParsed.entries.filter((e) => !e.isPlaceholder);
  const cleanHotText = realHotEntries.length
    ? realHotEntries
        .map((e) => `### ${e.id}｜${e.scope}${e.refs.length ? `｜refs: ${e.refs.join(', ')}` : ''}\n${e.cleanBody}`)
        .join('\n\n')
    : stripHtmlComments(hotRaw).replace(/^#.*$|^>.*$/gm, '').trim();

  const nowParsed = parseNow(nowRaw, nowDate);
  const nowItems = nowParsed.entries
    .filter((e) => !e.isPlaceholder)
    .map((e) => ({
      id: e.id,
      reviewBy: e.reviewBy,
      daysLeft: e.daysLeft,
      expired: e.expired,
      refs: e.refs,
      body: e.cleanBody,
    }));

  const qTerms = String(query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const allCards = parseEvents(eventsRaw, { maxBodyChars: maxCardChars, newestFirst: true });
  const filteredCards = qTerms.length
    ? allCards.filter((c) => {
        const hay = `${c.id} ${c.title} ${c.tags.join(' ')} ${c.fullBody}`.toLowerCase();
        return qTerms.every((t) => hay.includes(t));
      })
    : allCards;
  const cards = filteredCards.slice(0, maxCards).map((c) => ({
    id: c.id,
    title: c.title,
    time: c.time,
    source: c.source,
    client: c.client,
    tags: c.tags,
    pointers: c.pointers,
    status: c.status,
    supersedes: c.supersedes,
    supersededBy: c.supersededBy,
    body: c.body,
  }));

  const allCandidates = parseCandidates(candRaw, { nowDate, staleDays: cfg.candidateStaleDays });
  const pendingCandidates = allCandidates.filter((r) => r.isPending);
  const injectLogs = parseJsonlLog(injectLogRaw, maxLogRows);
  const auditLogs = parseJsonlLog(auditLogRaw, maxLogRows);
  const audit = exists ? auditVault(vaultRoot, { nowDate }) : null;
  const archive = scanArchiveStats(dataDir);

  const isVaultEmpty =
    realHotEntries.length === 0 &&
    !cleanHotText &&
    nowItems.length === 0 &&
    allCards.length === 0 &&
    allCandidates.length === 0 &&
    archive.totalFiles === 0;

  return {
    mode: 'read-only',
    root: sanitizeDisplayPath(dataDir),
    exists,
    isEmpty: isVaultEmpty,
    autonomy: cfg.autonomy,
    generatedAt: new Date(nowDate).toISOString(),
    hot: {
      text: cleanHotText,
      rawText: hotRaw.trim(),
      bytes: Buffer.byteLength(cleanHotText || '', 'utf8'),
      chars: Array.from(cleanHotText || '').length,
      limit: cfg.maxHotChars,
      entries: realHotEntries.length,
      items: realHotEntries.map((e) => ({
        id: e.id,
        scope: Array.isArray(e.scopes) && e.scopes.length ? e.scopes.join('｜') : e.scope,
        refs: e.refs,
        body: e.cleanBody,
      })),
    },
    now: {
      items: nowItems,
      activeCount: nowParsed.activeEntries.length,
      expiredCount: nowParsed.expiredEntries.length,
    },
    handoff: {
      path: handoffPath ? sanitizeDisplayPath(handoffPath) : null,
      text: clipCodepoints(handoffRaw, 2000, '…'),
    },
    archive,
    cards,
    matchedCards: filteredCards.length,
    totalCards: allCards.length,
    candidates: {
      pending: pendingCandidates,
      history: allCandidates.filter((r) => !r.isPending).slice(0, 30),
      staleCount: pendingCandidates.filter((r) => r.isStale).length,
      staleDays: cfg.candidateStaleDays,
    },
    audit,
    logs: {
      inject: injectLogs,
      audit: auditLogs,
      lastInject: injectLogs.find((r) => r.event === 'inject') ?? null,
    },
  };
}
