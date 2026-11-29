import fs from 'node:fs';
import path from 'node:path';
import { readSafe, stripHtmlComments } from './fs-utils.mjs';
import { parseCandidates, parseEvents, parseHot, parseNow } from './parser.mjs';
import { resolveDataDir, sanitizeDisplayPath } from './paths.mjs';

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

function firstSnippetAndLine(text, terms) {
  const rawLines = String(text ?? '').split('\n');
  const lowerTerms = terms.map((t) => t.toLowerCase());
  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) continue;
    const low = trimmed.toLowerCase();
    if (lowerTerms.some((t) => low.includes(t))) {
      return { line: i + 1, snippet: trimmed.slice(0, 160) };
    }
  }
  const firstNonEmpty = rawLines.findIndex((l) => l.trim());
  return {
    line: firstNonEmpty >= 0 ? firstNonEmpty + 1 : 1,
    snippet: firstNonEmpty >= 0 ? rawLines[firstNonEmpty].trim().slice(0, 160) : '',
  };
}

function firstSnippet(text, terms) {
  return firstSnippetAndLine(text, terms).snippet;
}

const PRIVATE_ARCHIVE_RE = /(?:^|\/)(?:PRIVATE|MEDS)\.md$/i;
const SKIP_JSONL_RE = /(?:^|\/)(?:logs\/|tombstones\.jsonl$|reminders-log\.jsonl$|inject-log\.jsonl$|audit\.jsonl$|recall-log\.jsonl$|forget-log\.jsonl$)/i;

function extractJsonlText(obj) {
  if (!obj || typeof obj !== 'object') return '';
  if (typeof obj.client === 'string' && typeof obj.role === 'string' && typeof obj.text === 'string') {
    const datePrefix = typeof obj.ts === 'string' && obj.ts.trim() ? `${obj.ts.slice(0, 16).replace('T', ' ')} ` : '';
    const roleLabel = obj.role === 'user' ? '你' : 'AI';
    return `${datePrefix}[${obj.client}/${roleLabel}] ${obj.text.trim()}`;
  }
  const pieces = [];
  for (const key of ['title', 'summary', 'text', 'content', 'message', 'body', 'snippet', 'topic', 'ts', 'timestamp', 'date']) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) pieces.push(val.trim());
  }
  return pieces.join(' · ');
}

function scanJsonlFile({ full, relName, rawTerms, bigrams, hits }) {
  const stat = fs.statSync(full);
  if (stat.size > 40 * 1024 * 1024) return;
  const raw = readSafe(full);
  if (!raw) return;
  const lines = raw.split('\n');
  const fileHits = [];
  for (let i = 0; i < lines.length; i += 1) {
    const lineStr = lines[i];
    if (!lineStr.trim()) continue;
    const low = lineStr.toLowerCase();
    // Fast prefilter before JSON.parse: require at least one raw term match
    if (!rawTerms.some((t) => low.includes(t))) continue;
    let textForScore = lineStr;
    try {
      const parsed = JSON.parse(lineStr);
      const extracted = extractJsonlText(parsed);
      if (extracted) textForScore = extracted;
    } catch {
      /* fallback to raw line */
    }
    const s = scoreText(textForScore, rawTerms, bigrams, 0.9);
    if (s.score > 0) {
      fileHits.push({
        kind: 'archive-jsonl',
        id: `${relName}:${i + 1}`,
        title: `${relName}（第 ${i + 1} 行）`,
        file: sanitizeDisplayPath(full),
        absFile: full,
        line: i + 1,
        score: s.score + (s.matchedTerms > 1 ? 6 : 0),
        status: 'archive',
        refs: [],
        snippet: textForScore.slice(0, 160),
      });
    }
  }
  fileHits.sort((a, b) => b.score - a.score || b.line - a.line);
  hits.push(...fileHits.slice(0, 3));
}

/**
 * Search across HOT.md, NOW.md, EVENTS.md, CANDIDATES.md (and archive/ .md/.txt/.jsonl if deep=true).
 * When deep=false and core layers find nothing, auto-searches archive/conversations/ unless disabled.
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
  } = {}
) {
  const kwList = Array.isArray(keywords)
    ? keywords.map((k) => String(k).trim()).filter(Boolean)
    : [String(keywords ?? '').trim()].filter(Boolean);
  if (!kwList.length) return [];

  const dataDir = resolveDataDir(vaultRoot);
  const joinedQuery = kwList.join(' ');
  const { rawTerms, bigrams } = tokenize(joinedQuery);
  const hits = [];

  // 1. HOT.md
  const hotFile = path.join(dataDir, 'HOT.md');
  if (fs.existsSync(hotFile)) {
    const { entries } = parseHot(readSafe(hotFile));
    for (const e of entries) {
      if (e.isPlaceholder) continue;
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
        });
      }
    }
  }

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
      const titleRes = scoreText(`${c.id} ${c.title}`, rawTerms, bigrams, 3);
      const tagRes = scoreText(c.tags.join(' '), rawTerms, bigrams, 2.5);
      const bodyRes = scoreText(c.fullBody, rawTerms, bigrams, 1);
      const total = titleRes.score + tagRes.score + bodyRes.score;
      if (total > 0) {
        const matched = new Set([
          ...rawTerms.filter((t) => `${c.id} ${c.title} ${c.tags.join(' ')} ${c.fullBody}`.toLowerCase().includes(t)),
        ]).size;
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
          snippet: r.observation.slice(0, 140),
        });
      }
    }
  }

  // 5. Optional deep scan of archive/ (.md, .txt, and conversation/index .jsonl)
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
    (includeConversations === true || (includeConversations === 'auto' && hits.length === 0))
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

  hits.sort((a, b) => b.score - a.score || b.id.localeCompare(a.id));
  return hits.slice(0, Math.max(1, limit));
}
