import { clipCodepoints, formatDateYMD, stripHtmlComments } from './fs-utils.mjs';

export const VALID_SCOPES = new Set(['all', 'main', 'critical']);
const EVENT_ID_RE = /^([A-Z]+-\d{4}-\d{2}-\d{2}-\d{2,})(?:\s*[｜|]\s*|\s+)?(.*)$/;
const HOT_HEADING_RE = /^###\s+([A-Z]+-\d+)\s*(?:[｜|](.*))?$/;
const NOW_HEADING_RE = /^###\s+(N-\d+)\s*(?:[｜|](.*))?$/;
const RESOLVED_STATUS_RE = /^(?:已|晋升|驳回|拒绝|作废|丢弃|drop|reject|promot|done|cancel)/i;

function extractRefs(parts) {
  const refs = [];
  for (const part of parts) {
    const m = /^refs\s*:\s*(.+)$/i.exec(part.trim());
    if (!m) continue;
    for (const token of m[1].split(/[,，\s]+/)) {
      const id = token.trim();
      if (id) refs.push(id);
    }
  }
  return Array.from(new Set(refs));
}

/**
 * Parse HOT.md into structured entries while detecting comment-only placeholder entries.
 */
export function parseHot(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const entries = [];
  let current = null;

  const flush = (endLine) => {
    if (!current) return;
    current.endLine = endLine;
    current.rawBody = current.bodyLines.join('\n').trim();
    current.cleanBody = stripHtmlComments(current.rawBody).trim();
    current.isPlaceholder = current.cleanBody.length === 0;
    delete current.bodyLines;
    entries.push(current);
    current = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^##\s+/.test(line)) {
      flush(i);
      continue;
    }
    const match = HOT_HEADING_RE.exec(line);
    if (match) {
      flush(i);
      const rest = (match[2] ?? '').split(/[｜|]/).map((s) => s.trim()).filter(Boolean);
      const declaredScopes = rest.filter((p) => VALID_SCOPES.has(p));
      const scope = declaredScopes[0] ?? rest[0] ?? '';
      const scopes = declaredScopes.length ? declaredScopes : scope ? [scope] : [];
      const refs = extractRefs(rest.slice(1));
      current = {
        id: match[1],
        scope,
        scopes,
        refs,
        heading: line,
        line: i + 1,
        bodyLines: [],
      };
      continue;
    }
    if (current) {
      current.bodyLines.push(line);
    }
  }
  flush(lines.length);
  return { raw: String(text ?? ''), entries };
}

/**
 * Filter HOT.md content by allowed scopes and drop placeholder-only template entries.
 * Returns '' if no non-placeholder entries match.
 */
export function filterHotByScope(text, allowedScopes = ['all', 'main', 'critical']) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n');
  if (!raw.trim()) return '';
  const allowSet = new Set((allowedScopes ?? []).map((s) => String(s).trim()).filter(Boolean));
  const { entries } = parseHot(raw);

  if (entries.length > 0) {
    const kept = entries.filter((e) => {
      if (e.isPlaceholder) return false;
      const list = Array.isArray(e.scopes) && e.scopes.length ? e.scopes : [e.scope];
      return list.some((s) => allowSet.has(s));
    });
    if (!kept.length) return '';
    return kept
      .map((e) => {
        const refSuffix = e.refs.length ? `｜refs: ${e.refs.join(', ')}` : '';
        return `### ${e.id}｜${e.scope}${refSuffix}\n${e.cleanBody}`;
      })
      .join('\n\n')
      .trim();
  }

  // Fallback for simple unscoped legacy HOT.md (no ### ID headings)
  const stripped = stripHtmlComments(raw)
    .split('\n')
    .filter((l) => l.trim() && !/^#\s+/.test(l) && !/^>\s*/.test(l))
    .join('\n')
    .trim();
  return stripped ? stripHtmlComments(raw).trim() : '';
}

function parseYMDToUTCms(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? '').trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Parse NOW.md entries with review_by expiration dates.
 */
export function parseNow(text, nowDate = new Date()) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const todayStr = formatDateYMD(nowDate);
  const todayMs = parseYMDToUTCms(todayStr) ?? Date.now();
  const entries = [];
  let current = null;

  const flush = (endLine) => {
    if (!current) return;
    current.endLine = endLine;
    current.rawBody = current.bodyLines.join('\n').trim();
    current.cleanBody = stripHtmlComments(current.rawBody).trim();
    current.isPlaceholder = current.cleanBody.length === 0;
    const dueMs = parseYMDToUTCms(current.reviewBy);
    if (dueMs !== null) {
      current.daysLeft = Math.floor((dueMs - todayMs) / 86400000);
      current.expired = !current.isPlaceholder && current.daysLeft < 0;
    } else {
      current.daysLeft = null;
      current.expired = false;
    }
    delete current.bodyLines;
    entries.push(current);
    current = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = NOW_HEADING_RE.exec(line);
    if (match) {
      flush(i);
      const parts = (match[2] ?? '').split(/[｜|]/).map((s) => s.trim());
      let reviewBy = '';
      for (const part of parts) {
        const rm = /^review_by\s*:\s*(\d{4}-\d{2}-\d{2})$/i.exec(part);
        if (rm) reviewBy = rm[1];
      }
      const refs = extractRefs(parts);
      current = {
        id: match[1],
        reviewBy,
        refs,
        heading: line,
        line: i + 1,
        bodyLines: [],
      };
      continue;
    }
    if (current) current.bodyLines.push(line);
  }
  flush(lines.length);

  const activeEntries = entries.filter((e) => !e.isPlaceholder && !e.expired);
  const expiredEntries = entries.filter((e) => !e.isPlaceholder && e.expired);
  const activeText = activeEntries
    .map((e) => {
      const meta = [
        e.reviewBy ? `review_by: ${e.reviewBy}` : '',
        e.refs.length ? `refs: ${e.refs.join(', ')}` : '',
      ].filter(Boolean);
      return `### ${e.id}${meta.length ? '｜' + meta.join('｜') : ''}\n${e.cleanBody}`;
    })
    .join('\n\n')
    .trim();

  return { entries, activeEntries, expiredEntries, activeText };
}

/**
 * Parse EVENTS.md into structured cards.
 * Supports 2+ digit sequence numbers and optional `｜` separator.
 */
export function parseEvents(text, { maxBodyChars, newestFirst = false } = {}) {
  const clean = stripHtmlComments(text);
  const lines = clean.split('\n');
  const cards = [];
  let current = null;

  const flush = (endLine) => {
    if (!current) return;
    current.endLine = endLine;
    const rawBody = current.bodyLines.join('\n').trim();
    const meta = parseEventMetadata(current.bodyLines);
    current.body = maxBodyChars ? clipCodepoints(rawBody, maxBodyChars, '…') : rawBody;
    current.fullBody = rawBody;
    Object.assign(current, meta);
    delete current.bodyLines;
    cards.push(current);
    current = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith('## ')) {
      flush(i);
      const heading = line.slice(3).trim();
      const match = EVENT_ID_RE.exec(heading);
      if (match) {
        current = {
          id: match[1],
          title: match[2].trim() || '（无标题）',
          line: i + 1,
          bodyLines: [],
        };
      }
      continue;
    }
    if (current) current.bodyLines.push(line);
  }
  flush(lines.length);

  if (newestFirst) {
    return [...cards].sort((a, b) => compareIdsDesc(a.id, b.id));
  }
  return cards;
}

function parseEventMetadata(bodyLines) {
  const meta = {
    time: '',
    source: '',
    client: '',
    tags: [],
    pointers: [],
    status: 'active',
    supersedes: '',
    supersededBy: '',
    fact: '',
  };
  for (const line of bodyLines) {
    const m = /^[-*]\s*([^：:]+)[：:]\s*(.*)$/.exec(line.trim());
    if (!m) continue;
    const key = m[1].trim();
    const val = m[2].trim();
    if (key === '时间') meta.time = val;
    else if (key === '出处' || key === '来源') meta.source = val;
    else if (key === '来源端') meta.client = val;
    else if (key === '标签') {
      meta.tags = val.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
    } else if (key === '结论指针') {
      const matches = val.match(/(?<![A-Za-z0-9-])([A-Z]+-\d+)(?![A-Za-z0-9-])/g) || [];
      meta.pointers = Array.from(new Set(matches));
    } else if (key === '状态') {
      meta.status = val || 'active';
      const sup = /已被\s*(E-\d{4}-\d{2}-\d{2}-\d{2,})\s*替代/i.exec(val);
      if (sup) meta.supersededBy = sup[1];
    } else if (key === '替代自') {
      meta.supersedes = val;
    } else if (key === '事实' || key === '内容') {
      meta.fact = val;
    }
  }
  return meta;
}

function compareIdsDesc(a, b) {
  const pa = /^([A-Z]+)-(\d{4})-(\d{2})-(\d{2})-(\d+)$/.exec(a);
  const pb = /^([A-Z]+)-(\d{4})-(\d{2})-(\d{2})-(\d+)$/.exec(b);
  if (!pa || !pb) return String(b).localeCompare(String(a));
  const dateA = `${pa[2]}-${pa[3]}-${pa[4]}`;
  const dateB = `${pb[2]}-${pb[3]}-${pb[4]}`;
  if (dateA !== dateB) return dateB.localeCompare(dateA);
  return Number(pb[5]) - Number(pa[5]);
}

/**
 * Parse CANDIDATES.md table rows (supports both 6-column legacy and 7-column v1 layout).
 */
export function parseCandidates(text, { nowDate = new Date(), staleDays = 7 } = {}) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const todayStr = formatDateYMD(nowDate);
  const todayMs = parseYMDToUTCms(todayStr) ?? Date.now();
  const rows = [];
  let hasTargetLayerCol = false;
  let sectionName = '';

  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (/^##\s+/.test(t)) {
      sectionName = t.replace(/^##\s+/, '').trim();
      hasTargetLayerCol = false;
      continue;
    }
    if (!t.startsWith('|')) continue;
    if (/^\|[\s\-:|]+\|$/.test(t)) continue;
    const cells = t.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    if (cells[0] === '编号') {
      hasTargetLayerCol = cells.includes('建议层');
      continue;
    }
    if (!/^[A-Z]+-[0-9A-Za-z]/.test(cells[0])) continue;

    const sectionResolved = /^(?:已裁决|已作废|已驳回|历史|归档)/i.test(sectionName);
    let date = '';
    let observation = '';
    let source = '';
    let targetLayer = '';
    let advice = '';
    let status = '';

    if (hasTargetLayerCol || cells.length >= 7) {
      date = cells[1] ?? '';
      observation = cells[2] ?? '';
      source = cells[3] ?? '';
      targetLayer = cells[4] ?? '';
      advice = cells[5] ?? '';
      status = cells[6] ?? '';
    } else if (sectionResolved && cells.length <= 5) {
      date = cells[1] ?? '';
      observation = cells[2] ?? '';
      if (cells.length === 4) {
        advice = cells[3] ?? '';
        status = `${sectionName}${advice ? `（${advice}）` : ''}`;
      } else {
        source = cells[3] ?? '';
        advice = cells[4] ?? '';
        status = sectionName;
      }
    } else {
      date = cells[1] ?? '';
      observation = cells[2] ?? '';
      source = cells[3] ?? '';
      advice = cells[4] ?? '';
      status = cells[5] ?? '';
    }

    const isPending = !sectionResolved && (!status || !RESOLVED_STATUS_RE.test(status.trim()));
    const dateMs = parseYMDToUTCms(date);
    const ageDays = dateMs !== null ? Math.max(0, Math.floor((todayMs - dateMs) / 86400000)) : null;
    const isStale = isPending && ageDays !== null && ageDays > staleDays;

    rows.push({
      id: cells[0],
      date,
      text: observation,
      observation,
      source,
      targetLayer,
      advice,
      status: status || '待确认',
      isPending,
      ageDays,
      isStale,
      line: i + 1,
    });
  }
  return rows;
}

/**
 * Extract only exact target sections from S0_HANDOFF.md (e.g. `##下一步` matches, `## 下一步骤` does not).
 */
export function parseHandoff(text, sections = ['下一步', '卡外说明']) {
  const wanted = (sections ?? []).map((t) => String(t).trim()).filter(Boolean);
  if (!wanted.length) return '';
  const clean = stripHtmlComments(text);
  const out = [];
  let take = false;
  for (const line of clean.split('\n')) {
    const heading = /^##\s*(.*)$/.exec(line);
    if (heading) {
      const title = heading[1].trim();
      take = wanted.some(
        (t) =>
          title === t ||
          title.startsWith(t + '（') ||
          title.startsWith(t + '(') ||
          title.startsWith(t + ' ')
      );
    }
    if (take) out.push(line);
  }
  return out.join('\n').trim();
}

/**
 * Parse JSONL log lines safely, skipping corrupted lines, returning newest-first.
 */
export function parseJsonlLog(text, limit = 30) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (row && typeof row === 'object') {
        rows.push(row);
      }
    } catch {
      /* skip corrupted line */
    }
  }
  return rows.slice(-limit).reverse();
}
