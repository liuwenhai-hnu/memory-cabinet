import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { clipCodepoints, formatDateTimeLocal, readSafe, stripHtmlComments } from './fs-utils.mjs';
import { parseCandidates, parseEvents, parseHot, parseNow } from './parser.mjs';
import { isInsideRoot, resolveDataDir, sanitizeDisplayPath } from './paths.mjs';

function tokenize(query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return { rawTerms: [], bigrams: [] };
  const rawTerms = q.split(/\s+/).filter(Boolean);
  const bigrams = new Set();
  for (const term of rawTerms) {
    const cjkRuns = term.match(/[\u4e00-\u9fff]{2,}/g) || [];
    for (const run of cjkRuns) {
      for (let i = 0; i < run.length - 1; i += 1) {
        bigrams.add(run.slice(i, i + 2));
      }
    }
  }
  return { rawTerms, bigrams: Array.from(bigrams) };
}

function scoreText(text, terms, bigrams, weight = 1) {
  const hay = String(text ?? '').toLowerCase();
  if (!hay) return { score: 0, matchedTerms: 0 };
  let score = 0;
  let matchedTerms = 0;
  for (const t of terms) {
    if (hay.includes(t)) {
      matchedTerms += 1;
      score += 10 * weight;
      if (t.length >= 4) score += 4 * weight;
    }
  }
  for (const bg of bigrams) {
    if (hay.includes(bg)) score += 2.5 * weight;
  }
  return { score, matchedTerms };
}

function snippetAroundMatch(text, terms, bigrams = [], radius = 85) {
  const clean = String(text ?? '').replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const chars = Array.from(clean);
  if (chars.length <= radius * 2 + 12) return clean;

  const lowerClean = clean.toLowerCase();
  const candidates = [...terms, ...bigrams].filter(Boolean);
  let bestCuIdx = -1;
  let matchedTermLen = 0;
  for (const term of candidates) {
    const idx = lowerClean.indexOf(term.toLowerCase());
    if (idx >= 0 && (bestCuIdx < 0 || idx < bestCuIdx)) {
      bestCuIdx = idx;
      matchedTermLen = Array.from(term).length;
    }
  }

  if (bestCuIdx < 0) {
    return clipCodepoints(clean, radius * 2, '…');
  }

  const centerCp = Math.min(chars.length, Array.from(clean.slice(0, bestCuIdx)).length);
  const start = Math.max(0, centerCp - radius);
  const end = Math.min(chars.length, centerCp + matchedTermLen + radius);
  return `${start > 0 ? '…' : ''}${chars.slice(start, end).join('')}${end < chars.length ? '…' : ''}`;
}

function firstSnippetAndLine(text, terms) {
  const rawLines = String(text ?? '').split('\n');
  const lowerTerms = terms.map((t) => t.toLowerCase());
  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) continue;
    const low = trimmed.toLowerCase();
    if (lowerTerms.some((t) => low.includes(t))) {
      return { line: i + 1, snippet: snippetAroundMatch(trimmed, terms) };
    }
  }
  const firstNonEmpty = rawLines.findIndex((l) => l.trim());
  return {
    line: firstNonEmpty >= 0 ? firstNonEmpty + 1 : 1,
    snippet: firstNonEmpty >= 0 ? clipCodepoints(rawLines[firstNonEmpty].trim(), 160, '…') : '',
  };
}

function firstSnippet(text, terms) {
  return firstSnippetAndLine(text, terms).snippet;
}

const PRIVATE_ARCHIVE_RE = /(?:^|\/)(?:PRIVATE|MEDS)\.md$/i;
const SKIP_JSONL_RE = /(?:^|\/)(?:logs\/|tombstones\.jsonl$|reminders-log\.jsonl$|inject-log\.jsonl$|audit\.jsonl$|recall-log\.jsonl$|forget-log\.jsonl$)/i;

function extractJsonlClean(obj) {
  if (!obj || typeof obj !== 'object') return { cleanText: '', displayPrefix: '', ts: '' };
  if (typeof obj.client === 'string' && typeof obj.role === 'string' && typeof obj.text === 'string') {
    const localTime = typeof obj.ts === 'string' && obj.ts.trim() ? formatDateTimeLocal(obj.ts) : '';
    const roleLabel = obj.role === 'user' ? '你' : 'AI';
    return {
      cleanText: obj.text.trim(),
      displayPrefix: `${localTime ? `${localTime} ` : ''}[${obj.client}/${roleLabel}] `,
      ts: obj.ts || '',
    };
  }
  const pieces = [];
  for (const key of ['title', 'summary', 'text', 'content', 'message', 'body', 'snippet', 'topic']) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) pieces.push(val.trim());
  }
  return {
    cleanText: pieces.join(' · '),
    displayPrefix: '',
    ts: String(obj.ts || obj.timestamp || obj.date || ''),
  };
}

function forEachLineSync(filePath, callback) {
  let fd = null;
  const CHUNK_SIZE = 256 * 1024;
  const buf = Buffer.allocUnsafe(CHUNK_SIZE);
  const decoder = new StringDecoder('utf8');
  let leftover = '';
  let lineNum = 0;

  try {
    fd = fs.openSync(filePath, 'r');
    while (true) {
      const n = fs.readSync(fd, buf, 0, CHUNK_SIZE, null);
      if (n <= 0) break;
      const chunk = leftover + decoder.write(buf.subarray(0, n));
      const parts = chunk.split('\n');
      leftover = parts.pop() || '';
      for (const line of parts) {
        lineNum += 1;
        callback(line, lineNum);
      }
    }
    const tail = leftover + decoder.end();
    if (tail) {
      lineNum += 1;
      callback(tail, lineNum);
    }
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function scanJsonlFile({ full, relName, rawTerms, bigrams, hits }) {
  const fileHits = [];
  forEachLineSync(full, (lineStr, lineNum) => {
    if (!lineStr.trim()) return;
    const low = lineStr.toLowerCase();
    // Fast prefilter before JSON.parse
    if (!rawTerms.some((t) => low.includes(t)) && !bigrams.some((b) => low.includes(b))) return;

    let cleanText = lineStr;
    let displayPrefix = '';
    let ts = '';
    try {
      const parsed = JSON.parse(lineStr);
      const info = extractJsonlClean(parsed);
      if (info.cleanText) {
        cleanText = info.cleanText;
        displayPrefix = info.displayPrefix;
        ts = info.ts;
      }
    } catch {
      /* fallback to raw line */
    }

    const s = scoreText(cleanText, rawTerms, bigrams, 0.9);
    if (s.score > 0) {
      fileHits.push({
        kind: 'archive-jsonl',
        id: `${relName}:${lineNum}`,
        title: `${relName}（第 ${lineNum} 行）`,
        file: sanitizeDisplayPath(full),
        absFile: full,
        line: lineNum,
        score: s.score + (s.matchedTerms > 1 ? 6 : 0),
        status: 'archive',
        refs: [],
        snippet: `${displayPrefix}${snippetAroundMatch(cleanText, rawTerms, bigrams, 85)}`,
        _matchedTerms: s.matchedTerms,
        _ts: ts,
      });
    }
  });
  fileHits.sort((a, b) => b.score - a.score || b.line - a.line);
  hits.push(...fileHits.slice(0, 3));
}

/**
 * Search across HOT.md, NOW.md, EVENTS.md, CANDIDATES.md (and archive/ .md/.txt/.jsonl if deep=true).
 * When deep=false and no core hit covers all query terms, auto-searches archive/conversations/ (main scope only).
 */
export function searchVault(
  vaultRoot,
  {
    keywords = [],
    limit = 5,
    deep = false,
    includeSuperseded = false,
    includePrivate = false,
    includeConversations = 'auto',
    scopes = ['all', 'main', 'critical'],
  } = {}
) {
  const kwList = Array.isArray(keywords)
    ? keywords.map((k) => String(k).trim()).filter(Boolean)
    : [String(keywords ?? '').trim()].filter(Boolean);
  if (!kwList.length) return [];

  const allowedScopes = Array.isArray(scopes) && scopes.length ? scopes : ['all', 'main', 'critical'];
  const allowMain = allowedScopes.includes('main');

  const dataDir = resolveDataDir(vaultRoot);
  const joinedQuery = kwList.join(' ');
  const { rawTerms, bigrams } = tokenize(joinedQuery);
  const hits = [];

  // 1. HOT.md (enforces scope visibility and records main-only references for EVENTS filtering)
  const hotFile = path.join(dataDir, 'HOT.md');
  const blockedHotIds = new Set();
  const allowedCardIds = new Set();
  const candidateBlockedCardIds = new Set();
  if (fs.existsSync(hotFile)) {
    const { entries } = parseHot(readSafe(hotFile));
    for (const e of entries) {
      if (e.isPlaceholder) continue;
      const entryScopes = Array.isArray(e.scopes) && e.scopes.length ? e.scopes : [e.scope];
      const allowed = entryScopes.some((sc) => allowedScopes.includes(sc));
      if (!allowed) {
        blockedHotIds.add(e.id);
        for (const ref of e.refs || []) candidateBlockedCardIds.add(ref);
        continue;
      }
      for (const ref of e.refs || []) allowedCardIds.add(ref);
      const bodyScore = scoreText(`${e.id} ${e.scope} ${e.cleanBody}`, rawTerms, bigrams, 1.5);
      if (bodyScore.score > 0) {
        hits.push({
          kind: 'hot',
          id: e.id,
          title: `便签 ${e.id}（${e.scope}）`,
          file: sanitizeDisplayPath(hotFile),
          absFile: hotFile,
          line: e.line,
          score: bodyScore.score + (bodyScore.matchedTerms > 1 ? 8 : 0),
          status: 'active',
          refs: e.refs,
          snippet: firstSnippet(e.cleanBody, rawTerms),
          _matchedTerms: bodyScore.matchedTerms,
          _ts: '',
        });
      }
    }
  }
  const blockedCardIds = new Set(
    Array.from(candidateBlockedCardIds).filter((id) => !allowedCardIds.has(id))
  );

  // 2. NOW.md
  const nowFile = path.join(dataDir, 'NOW.md');
  if (fs.existsSync(nowFile)) {
    const { entries } = parseNow(readSafe(nowFile));
    for (const e of entries) {
      if (e.isPlaceholder) continue;
      const s = scoreText(`${e.id} ${e.cleanBody}`, rawTerms, bigrams, 1.6);
      if (s.score > 0) {
        hits.push({
          kind: 'now',
          id: e.id,
          title: `近况 ${e.id}${e.reviewBy ? `（复核 ${e.reviewBy}）` : ''}`,
          file: sanitizeDisplayPath(nowFile),
          absFile: nowFile,
          line: e.line,
          score: s.score + (s.matchedTerms > 1 ? 8 : 0),
          status: e.expired ? 'expired' : 'active',
          refs: e.refs,
          snippet: firstSnippet(e.cleanBody, rawTerms),
          _matchedTerms: s.matchedTerms,
          _ts: e.reviewBy || '',
        });
      }
    }
  }

  // 3. EVENTS.md
  const eventsFile = path.join(dataDir, 'EVENTS.md');
  if (fs.existsSync(eventsFile)) {
    const cards = parseEvents(readSafe(eventsFile));
    for (const c of cards) {
      const isSuperseded = Boolean(c.supersededBy) || /已被.+替代/i.test(c.status);
      if (!includeSuperseded && isSuperseded) continue;
      if (
        !allowMain &&
        (blockedCardIds.has(c.id) ||
          (c.pointers.length > 0 && c.pointers.every((p) => blockedHotIds.has(p))))
      ) {
        continue;
      }
      const titleRes = scoreText(`${c.id} ${c.title}`, rawTerms, bigrams, 3);
      const tagRes = scoreText(c.tags.join(' '), rawTerms, bigrams, 2.5);
      const bodyRes = scoreText(c.fullBody, rawTerms, bigrams, 1);
      const total = titleRes.score + tagRes.score + bodyRes.score;
      if (total > 0) {
        const hay = `${c.id} ${c.title} ${c.tags.join(' ')} ${c.fullBody}`.toLowerCase();
        const matched = rawTerms.filter((t) => hay.includes(t)).length;
        const multiBonus = matched > 1 ? matched * 6 : 0;
        const penalty = isSuperseded ? 0.5 : 1;
        hits.push({
          kind: 'event',
          id: c.id,
          title: c.title,
          file: sanitizeDisplayPath(eventsFile),
          absFile: eventsFile,
          line: c.line,
          score: (total + multiBonus) * penalty,
          status: c.status || 'active',
          refs: c.pointers,
          snippet: firstSnippet(c.fact || c.fullBody, rawTerms),
          _matchedTerms: matched,
          _ts: c.time || '',
        });
      }
    }
  }

  // 4. CANDIDATES.md
  const candFile = path.join(dataDir, 'CANDIDATES.md');
  if (fs.existsSync(candFile)) {
    const rows = parseCandidates(readSafe(candFile));
    for (const r of rows) {
      const s = scoreText(`${r.id} ${r.observation} ${r.advice} ${r.status}`, rawTerms, bigrams, 1.2);
      if (s.score > 0) {
        hits.push({
          kind: 'candidate',
          id: r.id,
          title: `候选 ${r.id}（${r.status}）`,
          file: sanitizeDisplayPath(candFile),
          absFile: candFile,
          line: r.line,
          score: s.score,
          status: r.status,
          refs: [],
          snippet: clipCodepoints(r.observation, 140, '…'),
          _matchedTerms: s.matchedTerms,
          _ts: r.date || '',
        });
      }
    }
  }

  // 5. Optional deep scan of archive/ (.md, .txt, and conversation/index .jsonl)
  const hasFullCoreHit = hits.some((h) => h._matchedTerms >= rawTerms.length);
  if (deep && fs.existsSync(dataDir)) {
    const skipNames = new Set(['HOT.md', 'NOW.md', 'EVENTS.md', 'CANDIDATES.md', 'MIGRATION.md', 'S0_HANDOFF.md', 'README.md']);
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'logs' || entry.name === 'runtime' || entry.name === 'node_modules') continue;
          walk(full);
          continue;
        }
        const relName = path.relative(dataDir, full).replaceAll('\\', '/');
        if (!includePrivate && PRIVATE_ARCHIVE_RE.test(relName)) continue;

        if (/\.(md|txt)$/i.test(entry.name)) {
          if (dir === dataDir && skipNames.has(entry.name)) continue;
          const text = stripHtmlComments(readSafe(full));
          const s = scoreText(text, rawTerms, bigrams, 1);
          if (s.score > 0) {
            const loc = firstSnippetAndLine(text, rawTerms);
            hits.push({
              kind: 'archive',
              id: relName,
              title: relName,
              file: sanitizeDisplayPath(full),
              absFile: full,
              line: loc.line,
              score: s.score,
              status: 'archive',
              refs: [],
              snippet: loc.snippet,
              _matchedTerms: s.matchedTerms,
              _ts: '',
            });
          }
        } else if (/\.jsonl$/i.test(entry.name) && !SKIP_JSONL_RE.test(relName)) {
          scanJsonlFile({ full, relName, rawTerms, bigrams, hits });
        }
      }
    };
    walk(dataDir);
  } else if (
    !deep &&
    allowMain &&
    (includeConversations === true || (includeConversations === 'auto' && !hasFullCoreHit))
  ) {
    const convDir = path.join(dataDir, 'archive', 'conversations');
    if (fs.existsSync(convDir)) {
      const walkConv = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name.startsWith('.')) continue;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walkConv(full);
            continue;
          }
          const relName = path.relative(dataDir, full).replaceAll('\\', '/');
          if (!includePrivate && PRIVATE_ARCHIVE_RE.test(relName)) continue;
          if (/\.jsonl$/i.test(entry.name) && !SKIP_JSONL_RE.test(relName)) {
            scanJsonlFile({ full, relName, rawTerms, bigrams, hits });
          }
        }
      };
      walkConv(convDir);
    }
  }

  hits.sort(
    (a, b) =>
      b.score - a.score ||
      String(b._ts || '').localeCompare(String(a._ts || '')) ||
      (b.line || 0) - (a.line || 0) ||
      a.id.localeCompare(b.id)
  );
  return hits.slice(0, Math.max(1, limit)).map(({ _matchedTerms, _ts, ...clean }) => clean);
}

/**
 * Safely read a small window of lines around a search hit inside archive/conversations/*.jsonl.
 */
export function readConversationLines(vaultRoot, { file, line = 1, radius = 4, charOffset = 0 } = {}) {
  const rawInput = String(file ?? '').trim();
  if (!rawInput) throw new Error('必须提供对话文件路径 file');

  const dataDir = resolveDataDir(vaultRoot);
  const convRoot = path.join(dataDir, 'archive', 'conversations');
  if (!fs.existsSync(convRoot)) {
    throw new Error('记忆柜尚无已同步的跨端对话目录');
  }

  // Normalize relative, ~/.memory-cabinet/..., or hit id form (<rel>:line)
  let relCandidate = rawInput.replace(/:\d+$/, '');
  const marker = 'archive/conversations/';
  const markerIdx = relCandidate.replaceAll('\\', '/').indexOf(marker);
  if (markerIdx >= 0) {
    relCandidate = relCandidate.replaceAll('\\', '/').slice(markerIdx);
  }
  const targetAbs = path.isAbsolute(relCandidate)
    ? path.resolve(relCandidate)
    : path.resolve(dataDir, relCandidate);

  if (!isInsideRoot(convRoot, targetAbs) || !targetAbs.endsWith('.jsonl')) {
    throw new Error('越权路径：仅允许只读查看 archive/conversations/ 下的 .jsonl 对话记录');
  }
  if (!fs.existsSync(targetAbs)) {
    throw new Error(`未找到对话文件：${sanitizeDisplayPath(targetAbs)}`);
  }
  const realConv = fs.realpathSync(convRoot);
  const realTarget = fs.realpathSync(targetAbs);
  if (!isInsideRoot(realConv, realTarget)) {
    throw new Error('越权路径：禁止跨目录符号链接访问');
  }

  const targetLine = Number.isFinite(Number(line)) && Number(line) >= 1 ? Math.floor(Number(line)) : 1;
  const safeRadius = Number.isFinite(Number(radius)) ? Math.max(0, Math.min(20, Math.floor(Number(radius)))) : 4;
  const safeCharOffset = Number.isFinite(Number(charOffset)) && Number(charOffset) > 0 ? Math.floor(Number(charOffset)) : 0;
  const startLine = Math.max(1, targetLine - safeRadius);
  const endLine = targetLine + safeRadius;

  const lines = [];
  let totalLines = 0;
  forEachLineSync(realTarget, (lineStr, lineNum) => {
    totalLines = lineNum;
    if (lineNum < startLine || lineNum > endLine || !lineStr.trim()) return;
    let formatted = lineStr.trim();
    try {
      const obj = JSON.parse(lineStr);
      const info = extractJsonlClean(obj);
      if (info.cleanText) formatted = `${info.displayPrefix}${info.cleanText}`;
    } catch {
      /* keep raw line */
    }
    const perLineLimit = lineNum === targetLine ? 10000 : 2500;
    const chars = Array.from(formatted);
    const sliced =
      lineNum === targetLine && safeCharOffset > 0
        ? chars.slice(safeCharOffset)
        : chars;
    const body =
      sliced.length <= perLineLimit
        ? sliced.join('')
        : `${sliced.slice(0, perLineLimit).join('')}\n…（可用 charOffset=${(lineNum === targetLine ? safeCharOffset : 0) + perLineLimit} 续读）`;
    lines.push({ line: lineNum, totalChars: chars.length, text: body });
  });

  const text = clipCodepoints(
    lines.map((l) => `[第 ${l.line} 行] ${l.text}`).join('\n\n'),
    14000
  );
  return {
    file: sanitizeDisplayPath(realTarget),
    startLine,
    endLine: Math.min(endLine, totalLines),
    totalLines,
    lines,
    text,
  };
}
