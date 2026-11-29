import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  atomicWriteFile,
  formatDateYMD,
  readSafe,
  withVaultLock,
} from './fs-utils.mjs';
import { resolveDataDir, resolveLogFile, sanitizeDisplayPath } from './paths.mjs';

const MAX_RECENT_CHATS = 20;

function safeSegment(raw, fallback = 'unknown') {
  const s = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^\.+/, '');
  return s || fallback;
}

function cleanTitleText(raw) {
  let s = String(raw ?? '')
    .replace(/@\[[^\]]*\]/g, ' ')
    .replace(/https?:\/\/\S+/g, '[链接]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '（无标题对话）';
  const chars = Array.from(s);
  return chars.length <= 44 ? s : `${chars.slice(0, 44).join('')}…`;
}

function cleanAntigravityUserText(raw) {
  let s = String(raw ?? '');
  const reqMatch = s.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  if (reqMatch) {
    s = reqMatch[1];
  } else {
    s = s
      .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/g, '')
      .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
      .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/g, '');
  }
  return s.replace(/\r\n/g, '\n').trim();
}

const CODEX_SKIP_PREFIXES = [
  '# AGENTS.md instructions',
  '<INSTRUCTIONS>',
  '<environment_context>',
  '<user_instructions>',
  '<permissions instructions>',
  '<collaboration_mode>',
  '<turn_aborted>',
  '<app-context>',
  '<skill>',
];

function cleanCodexText(raw) {
  const s = String(raw ?? '')
    .replace(/<environment_context>[\s\S]*?<\/environment_context>/g, '')
    .replace(/<INSTRUCTIONS>[\s\S]*?<\/INSTRUCTIONS>/g, '')
    .replace(/<user_instructions>[\s\S]*?<\/user_instructions>/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!s) return '';
  for (const prefix of CODEX_SKIP_PREFIXES) {
    if (s.startsWith(prefix)) return '';
  }
  return s;
}

function inferLocalMonth(tsStr) {
  const d = tsStr ? new Date(tsStr) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const ymd = formatDateYMD(valid);
  return { ymd, ym: ymd.slice(0, 7) };
}

function pickAntigravitySourcePath(inputPath) {
  const resolved = path.resolve(inputPath);
  if (path.basename(resolved) === 'transcript.jsonl') {
    const fullSibling = path.join(path.dirname(resolved), 'transcript_full.jsonl');
    if (fs.existsSync(fullSibling)) {
      try {
        if (fs.statSync(fullSibling).size > 0) return fullSibling;
      } catch {
        /* fallback to compact transcript */
      }
    }
  }
  return resolved;
}

function inferAntigravityConversationId(filePath, explicitId) {
  if (typeof explicitId === 'string' && explicitId.trim()) {
    return safeSegment(explicitId);
  }
  const normalized = String(filePath).replaceAll('\\', '/');
  const brainMatch = normalized.match(/\/brain\/([^/]+)\//);
  if (brainMatch) return safeSegment(brainMatch[1]);
  const sysMatch = normalized.match(/\/([^/]+)\/\.system_generated\/logs\//);
  if (sysMatch) return safeSegment(sysMatch[1]);
  return safeSegment(path.basename(path.dirname(path.resolve(filePath))));
}

function inferCodexSessionIdFromName(filePath) {
  const base = path.basename(filePath, '.jsonl');
  const uuidMatch = base.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  return uuidMatch ? uuidMatch[1] : '';
}

function inferCodexSessionId(filePath) {
  const fromName = inferCodexSessionIdFromName(filePath);
  if (fromName) return fromName;
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.allocUnsafe(8192);
      const n = fs.readSync(fd, buf, 0, 8192, 0);
      const headLine = buf.subarray(0, n).toString('utf8').split('\n')[0];
      if (headLine.trim()) {
        const obj = JSON.parse(headLine);
        if (obj?.type === 'session_meta' && typeof obj.payload?.id === 'string' && obj.payload.id.trim()) {
          return obj.payload.id.trim();
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    /* fallback to file stem */
  }
  return path.basename(filePath, '.jsonl');
}

function loadCodexThreadTitles(codexDir) {
  const map = new Map();
  const idxRaw = readSafe(path.join(codexDir, 'session_index.jsonl'));
  if (!idxRaw) return map;
  for (const line of idxRaw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (typeof obj?.id === 'string' && typeof obj?.thread_name === 'string') {
        map.set(obj.id.trim(), obj.thread_name.trim());
      }
    } catch {
      /* ignore malformed line */
    }
  }
  return map;
}

function readNewByteSlice(filePath, prevOffset) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return { exists: false, changed: false };
  }
  let offset = Number.isFinite(prevOffset) && prevOffset >= 0 ? prevOffset : 0;
  let reset = false;
  if (stat.size < offset) {
    offset = 0;
    reset = true;
  }
  if (stat.size === offset) {
    return { exists: true, changed: false, reset: false, size: stat.size, mtimeMs: stat.mtimeMs };
  }

  const bytesToRead = stat.size - offset;
  const buf = Buffer.allocUnsafe(bytesToRead);
  const fd = fs.openSync(filePath, 'r');
  try {
    let totalRead = 0;
    while (totalRead < bytesToRead) {
      const n = fs.readSync(fd, buf, totalRead, bytesToRead - totalRead, offset + totalRead);
      if (n <= 0) break;
      totalRead += n;
    }
    const filled = totalRead === bytesToRead ? buf : buf.subarray(0, totalRead);
    const lastNl = filled.lastIndexOf(0x0a);
    let consumeLen = 0;
    if (lastNl < 0) {
      try {
        JSON.parse(filled.toString('utf8'));
        consumeLen = filled.length;
      } catch {
        return { exists: true, changed: false, reset: false, size: stat.size, mtimeMs: stat.mtimeMs };
      }
    } else if (lastNl + 1 < filled.length) {
      consumeLen = lastNl + 1;
      try {
        JSON.parse(filled.subarray(lastNl + 1).toString('utf8'));
        consumeLen = filled.length;
      } catch {
        /* stop cleanly at last complete newline */
      }
    } else {
      consumeLen = filled.length;
    }

    return {
      exists: true,
      changed: consumeLen > 0,
      reset,
      text: filled.subarray(0, consumeLen).toString('utf8'),
      nextOffset: offset + consumeLen,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
  } finally {
    fs.closeSync(fd);
  }
}

function parseAntigravityLines(chunkText, conversationId) {
  const records = [];
  let userAdded = 0;
  let assistantAdded = 0;
  let firstUserTitle = '';
  let firstTs = '';
  let lastTs = '';

  for (const line of chunkText.split('\n')) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const ts = typeof obj.created_at === 'string' ? obj.created_at : '';
    if (ts) {
      if (!firstTs) firstTs = ts;
      lastTs = ts;
    }
    if (obj.type === 'USER_INPUT' && obj.source === 'USER_EXPLICIT') {
      const text = cleanAntigravityUserText(obj.content);
      if (!text) continue;
      userAdded += 1;
      if (!firstUserTitle) firstUserTitle = cleanTitleText(text);
      records.push({
        ts,
        client: 'antigravity',
        conversationId,
        role: 'user',
        text: text.replace(/\r\n/g, '\n').trim(),
        step: Number.isInteger(obj.step_index) ? obj.step_index : undefined,
      });
    } else if (obj.type === 'PLANNER_RESPONSE' && typeof obj.content === 'string' && obj.content.trim()) {
      assistantAdded += 1;
      records.push({
        ts,
        client: 'antigravity',
        conversationId,
        role: 'assistant',
        text: obj.content.replace(/\r\n/g, '\n').trim(),
        step: Number.isInteger(obj.step_index) ? obj.step_index : undefined,
      });
    }
  }

  return { records, userAdded, assistantAdded, firstUserTitle, firstTs, lastTs, isSubagentOrReview: false };
}

function parseCodexLines(chunkText, sessionId, titleHint, prevUsers = 0) {
  const records = [];
  let userAdded = 0;
  let assistantAdded = 0;
  let firstUserTitle = '';
  let firstTs = '';
  let lastTs = '';
  let isSubagentOrReview = prevUsers === 0 && titleHint === 'Guardian review';

  for (const line of chunkText.split('\n')) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const ts = typeof obj.timestamp === 'string' ? obj.timestamp : '';
    if (ts) {
      if (!firstTs) firstTs = ts;
      lastTs = ts;
    }
    if (obj.type === 'session_meta') {
      const pl = obj.payload || {};
      if (prevUsers === 0 && pl.parent_thread_id) {
        isSubagentOrReview = true;
      }
      continue;
    }
    if (obj.type !== 'response_item') continue;
    const pl = obj.payload || {};
    if (pl.type !== 'message') continue;
    if (pl.role !== 'user' && pl.role !== 'assistant') continue;

    const pieces = [];
    if (typeof pl.content === 'string') {
      if (
        prevUsers === 0 &&
        userAdded === 0 &&
        pl.role === 'user' &&
        pl.content.trimStart().startsWith('The following is the Codex agent history')
      ) {
        isSubagentOrReview = true;
      }
      const cleaned = pl.role === 'user' ? cleanCodexText(pl.content) : pl.content.trim();
      if (cleaned) pieces.push(cleaned);
    } else if (Array.isArray(pl.content)) {
      for (const item of pl.content) {
        const rawText = typeof item?.text === 'string' ? item.text : '';
        if (!rawText) continue;
        if (
          prevUsers === 0 &&
          userAdded === 0 &&
          pl.role === 'user' &&
          rawText.trimStart().startsWith('The following is the Codex agent history')
        ) {
          isSubagentOrReview = true;
        }
        const cleaned = pl.role === 'user' ? cleanCodexText(rawText) : rawText.trim();
        if (cleaned) pieces.push(cleaned);
      }
    }

    const joined = pieces.join('\n').trim();
    if (!joined) continue;
    if (pl.role === 'user') {
      userAdded += 1;
      if (!firstUserTitle) firstUserTitle = cleanTitleText(joined);
    } else {
      assistantAdded += 1;
    }
    records.push({
      ts,
      client: 'codex',
      conversationId: sessionId,
      role: pl.role,
      text: joined.replace(/\r\n/g, '\n').trim(),
    });
  }

  return { records, userAdded, assistantAdded, firstUserTitle, firstTs, lastTs, isSubagentOrReview };
}

function loadSyncState(stateFile) {
  const raw = readSafe(stateFile);
  if (!raw) return { version: 1, entries: {} };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object') {
      return parsed;
    }
  } catch {
    /* recreate corrupt state cleanly */
  }
  return { version: 1, entries: {} };
}

function buildRecentChatsIndex(state) {
  const items = [];
  for (const entry of Object.values(state.entries || {})) {
    if (!entry || entry.skippedSubagent || !(entry.userCount > 0) || !entry.relPath) continue;
    const date = (entry.lastTs && inferLocalMonth(entry.lastTs).ymd) || entry.date || '';
    items.push({
      client: entry.client,
      conversationId: entry.conversationId,
      date,
      lastTs: entry.lastTs || date,
      title: entry.title || '（无标题对话）',
      userCount: entry.userCount,
      assistantCount: entry.assistantCount || 0,
      relPath: entry.relPath,
    });
  }
  items.sort((a, b) => String(b.lastTs).localeCompare(String(a.lastTs)) || a.conversationId.localeCompare(b.conversationId));
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    items: items.slice(0, MAX_RECENT_CHATS),
  };
}

function isEntryStatUnchanged(prev, sourcePath) {
  if (!prev) return false;
  try {
    const stat = fs.statSync(sourcePath);
    return (
      prev.sourceKey === sanitizeDisplayPath(sourcePath) &&
      prev.byteOffset === stat.size &&
      prev.mtimeMs === stat.mtimeMs
    );
  } catch {
    return false;
  }
}

function recordSignature(rec) {
  return `${rec.ts || ''}|${rec.role || ''}|${rec.step ?? ''}|${String(rec.text || '').slice(0, 80)}`;
}

function filterTailDuplicates(absOut, records) {
  if (!records.length || !fs.existsSync(absOut)) return records;
  let tailRaw = '';
  try {
    const stat = fs.statSync(absOut);
    const readLen = Math.min(stat.size, 32768);
    if (readLen <= 0) return records;
    const fd = fs.openSync(absOut, 'r');
    try {
      const buf = Buffer.allocUnsafe(readLen);
      const n = fs.readSync(fd, buf, 0, readLen, stat.size - readLen);
      tailRaw = buf.subarray(0, n).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return records;
  }
  const seen = new Set();
  const lines = tailRaw.split('\n').slice(-25);
  for (const ln of lines) {
    if (!ln.trim()) continue;
    try {
      seen.add(recordSignature(JSON.parse(ln)));
    } catch {
      /* ignore partial head line of tail window */
    }
  }
  return records.filter((r) => !seen.has(recordSignature(r)));
}

function syncItemsWithLock(vaultRoot, candidates, { forceReset = false, lockTimeoutMs = 5000 } = {}) {
  const dataDir = resolveDataDir(vaultRoot);
  const stateFile = resolveLogFile(vaultRoot, 'chat-sync-state.json');
  const recentFile = resolveLogFile(vaultRoot, 'recent-chats.json');

  // Fast pre-check before acquiring lock so idle/no-op hooks cost ~1ms with 0 disk writes
  const preState = loadSyncState(stateFile);
  const pending = forceReset
    ? candidates
    : candidates.filter((item) => !isEntryStatUnchanged(preState.entries[item.stateKey], item.sourcePath));
  if (!pending.length) {
    return { updated: 0, skipped: candidates.length, messagesAdded: 0, touchedPaths: [] };
  }

  return withVaultLock(
    dataDir,
    () => {
      const state = loadSyncState(stateFile);
      let updated = 0;
      let skipped = candidates.length - pending.length;
      let messagesAdded = 0;
      const touchedPaths = [];

      for (const item of pending) {
        const prev = state.entries[item.stateKey];
        const sourceKey = sanitizeDisplayPath(item.sourcePath);
        const sourceChanged = Boolean(prev && prev.sourceKey && prev.sourceKey !== sourceKey);
        const prevOffset = forceReset || sourceChanged ? 0 : prev?.byteOffset || 0;

        const slice = readNewByteSlice(item.sourcePath, prevOffset);
        if (!slice.exists || !slice.changed) {
          skipped += 1;
          continue;
        }

        const reset = forceReset || sourceChanged || slice.reset || !prev;
        const prevUsers = reset ? 0 : prev?.userCount || 0;
        const parsed =
          item.client === 'antigravity'
            ? parseAntigravityLines(slice.text, item.conversationId)
            : parseCodexLines(slice.text, item.conversationId, item.titleHint, prevUsers);

        const totalUsers = prevUsers + parsed.userAdded;
        const totalAssistant = (reset ? 0 : prev?.assistantCount || 0) + parsed.assistantAdded;

        if ((parsed.isSubagentOrReview && prevUsers === 0) || totalUsers === 0) {
          state.entries[item.stateKey] = {
            client: item.client,
            conversationId: item.conversationId,
            sourceKey,
            byteOffset: slice.nextOffset,
            size: slice.size,
            mtimeMs: slice.mtimeMs,
            userCount: 0,
            assistantCount: totalAssistant,
            skippedSubagent: true,
          };
          atomicWriteFile(stateFile, JSON.stringify(state, null, 2) + '\n');
          updated += 1;
          continue;
        }

        const existingRel = !reset ? prev?.relPath : '';
        const month = existingRel
          ? existingRel.split('/')[3] || inferLocalMonth(parsed.firstTs || parsed.lastTs).ym
          : inferLocalMonth(parsed.firstTs || parsed.lastTs).ym;
        const relPath =
          existingRel || `archive/conversations/${item.client}/${month}/${safeSegment(item.conversationId)}.jsonl`;
        const absOut = path.join(dataDir, relPath);

        const recordsToWrite = reset ? parsed.records : filterTailDuplicates(absOut, parsed.records);
        const outText = recordsToWrite.length ? recordsToWrite.map((r) => JSON.stringify(r)).join('\n') + '\n' : '';
        if (reset) {
          atomicWriteFile(absOut, outText);
        } else if (outText) {
          fs.mkdirSync(path.dirname(absOut), { recursive: true });
          fs.appendFileSync(absOut, outText, 'utf8');
        }

        const title =
          (item.titleHint && item.titleHint !== 'Guardian review' && cleanTitleText(item.titleHint)) ||
          (!reset && prev?.title) ||
          parsed.firstUserTitle ||
          '（无标题对话）';

        const lastTs = parsed.lastTs || (!reset && prev?.lastTs) || new Date().toISOString();
        state.entries[item.stateKey] = {
          client: item.client,
          conversationId: item.conversationId,
          sourceKey,
          byteOffset: slice.nextOffset,
          size: slice.size,
          mtimeMs: slice.mtimeMs,
          userCount: totalUsers,
          assistantCount: totalAssistant,
          lastTs,
          date: inferLocalMonth(lastTs).ymd,
          title,
          relPath,
          skippedSubagent: false,
        };
        // Persist offset state immediately after each file so interrupted batches cannot double-append
        atomicWriteFile(stateFile, JSON.stringify(state, null, 2) + '\n');
        messagesAdded += recordsToWrite.length;
        if (recordsToWrite.length > 0 || reset) touchedPaths.push(relPath);
        updated += 1;
      }

      if (updated > 0) {
        atomicWriteFile(recentFile, JSON.stringify(buildRecentChatsIndex(state), null, 2) + '\n');
      }

      return { updated, skipped, messagesAdded, touchedPaths };
    },
    { timeoutMs: lockTimeoutMs }
  );
}

function collectFilesRecursive(dir, predicate) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (cur) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (predicate(full, entry.name)) out.push(full);
    }
  };
  walk(dir);
  return out;
}

function buildCodexCandidates({ codexDir = path.join(os.homedir(), '.codex'), maxFiles = 0 } = {}) {
  const sessionsDir = path.join(codexDir, 'sessions');
  if (!fs.existsSync(sessionsDir)) return [];
  const titles = loadCodexThreadTitles(codexDir);
  let files = collectFilesRecursive(sessionsDir, (_, name) => name.endsWith('.jsonl'));
  if (maxFiles > 0 && files.length > maxFiles) {
    files = files
      .map((f) => ({ f, mtimeMs: fs.statSync(f).mtimeMs }))
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, maxFiles)
      .map((x) => x.f);
  }
  return files.map((filePath) => {
    const sid = inferCodexSessionId(filePath);
    return {
      stateKey: `codex:${sid}`,
      client: 'codex',
      conversationId: sid,
      sourcePath: filePath,
      titleHint: titles.get(sid) || '',
    };
  });
}

/**
 * Incrementally sync a single Antigravity transcript into archive/conversations/antigravity/.
 */
export function syncAntigravityTranscript({ vaultRoot, transcriptPath, conversationId } = {}) {
  if (!transcriptPath || typeof transcriptPath !== 'string') {
    return { updated: 0, skipped: 0, messagesAdded: 0, touchedPaths: [] };
  }
  const actualPath = pickAntigravitySourcePath(transcriptPath);
  if (!fs.existsSync(actualPath)) {
    return { updated: 0, skipped: 0, messagesAdded: 0, touchedPaths: [] };
  }
  const cid = inferAntigravityConversationId(actualPath, conversationId);
  return syncItemsWithLock(vaultRoot, [
    {
      stateKey: `antigravity:${cid}`,
      client: 'antigravity',
      conversationId: cid,
      sourcePath: actualPath,
    },
  ]);
}

/**
 * Single-lock batch sync for Antigravity Stop hooks (optionally also checking latest Codex sessions).
 */
export function syncTurnBatch({
  vaultRoot,
  transcriptPath,
  conversationId,
  codexDir = path.join(os.homedir(), '.codex'),
  codexMaxFiles = 3,
  syncCodex = false,
} = {}) {
  const candidates = [];
  if (transcriptPath && typeof transcriptPath === 'string') {
    const actualPath = pickAntigravitySourcePath(transcriptPath);
    if (fs.existsSync(actualPath)) {
      const cid = inferAntigravityConversationId(actualPath, conversationId);
      candidates.push({
        stateKey: `antigravity:${cid}`,
        client: 'antigravity',
        conversationId: cid,
        sourcePath: actualPath,
      });
    }
  }
  if (syncCodex) {
    candidates.push(...buildCodexCandidates({ codexDir, maxFiles: codexMaxFiles }));
  }
  if (!candidates.length) {
    return { updated: 0, skipped: 0, messagesAdded: 0, touchedPaths: [] };
  }
  return syncItemsWithLock(vaultRoot, candidates, { lockTimeoutMs: 2500 });
}

/**
 * Incrementally sync all Antigravity transcripts under ~/.gemini/antigravity/brain/.
 */
export function syncAllAntigravityTranscripts({
  vaultRoot,
  brainDir = path.join(os.homedir(), '.gemini', 'antigravity', 'brain'),
  forceReset = false,
} = {}) {
  if (!fs.existsSync(brainDir)) {
    return { updated: 0, skipped: 0, messagesAdded: 0, touchedPaths: [] };
  }
  const candidates = [];
  for (const entry of fs.readdirSync(brainDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const compactPath = path.join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
    const fullPath = path.join(brainDir, entry.name, '.system_generated', 'logs', 'transcript_full.jsonl');
    const chosen = fs.existsSync(compactPath)
      ? pickAntigravitySourcePath(compactPath)
      : fs.existsSync(fullPath)
        ? fullPath
        : '';
    if (!chosen || !fs.existsSync(chosen)) continue;
    const cid = safeSegment(entry.name);
    candidates.push({
      stateKey: `antigravity:${cid}`,
      client: 'antigravity',
      conversationId: cid,
      sourcePath: chosen,
    });
  }
  return syncItemsWithLock(vaultRoot, candidates, { forceReset });
}

/**
 * Incrementally sync Codex rollout sessions under ~/.codex/sessions/.
 */
export function syncAllCodexSessions({
  vaultRoot,
  codexDir = path.join(os.homedir(), '.codex'),
  maxFiles = 0,
  forceReset = false,
} = {}) {
  const candidates = buildCodexCandidates({ codexDir, maxFiles });
  if (!candidates.length) {
    return { updated: 0, skipped: 0, messagesAdded: 0, touchedPaths: [] };
  }
  return syncItemsWithLock(vaultRoot, candidates, { forceReset });
}

/**
 * Incrementally sync both Antigravity and Codex conversations into archive/conversations/.
 */
export function syncAllChats({ vaultRoot, brainDir, codexDir, forceReset = false } = {}) {
  const agy = syncAllAntigravityTranscripts({ vaultRoot, brainDir, forceReset });
  const codex = syncAllCodexSessions({ vaultRoot, codexDir, forceReset });
  return {
    antigravity: agy,
    codex,
    totalUpdated: agy.updated + codex.updated,
    totalMessagesAdded: agy.messagesAdded + codex.messagesAdded,
  };
}

/**
 * Read the lightweight recent cross-client chat directory from logs/recent-chats.json.
 */
export function readRecentChats(vaultRoot, { limit = 5 } = {}) {
  const raw = readSafe(resolveLogFile(vaultRoot, 'recent-chats.json'));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed?.items) ? parsed.items : [];
    return items.slice(0, Math.max(0, limit));
  } catch {
    return [];
  }
}
