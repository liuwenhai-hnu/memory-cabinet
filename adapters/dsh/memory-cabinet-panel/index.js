// memory-cabinet-panel —— 记忆柜的侧栏页（宿主半边 v1.0）
//
// 纯只读：把工作区 memory/ 或全局 ~/.memory-cabinet/ 下的 Markdown 整理成 JSON，交给前端渲染。
// 不写任何文件。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const name = 'memory-cabinet-panel';
export const inject = ['connection', 'webServer'];

const DEFAULTS = {
  routePath: '/memory-cabinet-panel',
  root: null,
  maxCards: 60,
  maxCardChars: 1200,
  maxLogRows: 30,
};
const DIRECT_FILES = ['HOT.md', 'EVENTS.md', 'CANDIDATES.md', 'NOW.md', 'config.json'];
const RESOLVED_STATUS_RE = /^(?:已|晋升|驳回|拒绝|作废|丢弃|drop|reject|promot|done|cancel)/i;

const readSafe = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

/** 按码点安全截断，避免切出半个 emoji。 */
export const clip = (text, limit) => {
  const body = String(text ?? '').replace(/\r\n/g, '\n').trim();
  const chars = Array.from(body);
  if (!body || !(limit > 0) || chars.length <= limit) return body;
  return chars.slice(0, limit).join('') + '…';
};

function compareCardIdDesc(a, b) {
  const pa = /^([A-Z]+)-(\d{4})-(\d{2})-(\d{2})-(\d+)$/.exec(a);
  const pb = /^([A-Z]+)-(\d{4})-(\d{2})-(\d{2})-(\d+)$/.exec(b);
  if (!pa || !pb) return String(b).localeCompare(String(a));
  const dA = `${pa[2]}-${pa[3]}-${pa[4]}`;
  const dB = `${pb[2]}-${pb[3]}-${pb[4]}`;
  if (dA !== dB) return dB.localeCompare(dA);
  return Number(pb[5]) - Number(pa[5]);
}

/** 事件卡：按 `## E-年-月-日-序号` 切块（支持 2 位及以上序号），最新在前。 */
export function parseCards(text, limit = DEFAULTS.maxCardChars) {
  const cards = [];
  const clean = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const blocks = clean.split(/^## /m).slice(1);
  for (const block of blocks) {
    const heading = block.split('\n')[0].trim();
    const match = /^([A-Z]+-\d{4}-\d{2}-\d{2}-\d{2,})(?:\s*[｜|]\s*|\s+)?(.*)$/.exec(heading);
    if (!match) continue;
    const body = block.split('\n').slice(1).join('\n').trim();
    cards.push({ id: match[1], title: match[2].trim() || '（无标题）', body: clip(body, limit) });
  }
  cards.sort((a, b) => compareCardIdDesc(a.id, b.id));
  return cards;
}

function localDateYMD(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 解析 NOW.md 近况条目。 */
export function parseNowEntries(text, nowDate = new Date()) {
  const today = localDateYMD(nowDate);
  const items = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const body = cur.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();
    if (body) {
      items.push({
        id: cur.id,
        reviewBy: cur.reviewBy,
        expired: Boolean(cur.reviewBy && cur.reviewBy < today),
        body,
      });
    }
    cur = null;
  };
  for (const line of String(text ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const m = /^###\s+(N-\d+)\s*(?:[｜|](.*))?$/.exec(line);
    if (m) {
      flush();
      const parts = (m[2] ?? '').split(/[｜|]/).map((s) => s.trim());
      let reviewBy = '';
      for (const p of parts) {
        const rm = /^review_by\s*:\s*(\d{4}-\d{2}-\d{2})$/i.exec(p);
        if (rm) reviewBy = rm[1];
      }
      cur = { id: m[1], reviewBy, lines: [] };
      continue;
    }
    if (cur) cur.lines.push(line);
  }
  flush();
  return items;
}

/** 候选：Markdown 表格行，第一列是编号（K-xx / C-xx），兼容 6 列和 7 列。 */
export function parseCandidates(text) {
  const rows = [];
  let hasLayerCol = false;
  for (const line of String(text ?? '').split('\n')) {
    const t = line.trim();
    if (!t.startsWith('|')) continue;
    if (/^\|[\s\-:|]+\|$/.test(t)) continue;
    const cells = t.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    if (cells[0] === '编号') {
      hasLayerCol = cells.includes('建议层');
      continue;
    }
    if (!/^[KC]-\d/.test(cells[0])) continue;
    if (hasLayerCol || cells.length >= 7) {
      rows.push({
        id: cells[0],
        date: cells[1] ?? '',
        text: cells[2] ?? '',
        source: cells[3] ?? '',
        targetLayer: cells[4] ?? '',
        advice: cells[5] ?? '',
        status: cells[6] ?? '',
      });
    } else {
      rows.push({
        id: cells[0],
        date: cells[1] ?? '',
        text: cells[2] ?? '',
        source: cells[3] ?? '',
        targetLayer: '',
        advice: cells[4] ?? '',
        status: cells[5] ?? '',
      });
    }
  }
  return rows;
}

/** 注入日志：JSONL，取最后 N 行。 */
export function parseLog(text, limit = DEFAULTS.maxLogRows) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      rows.push({ ts: row.ts ?? '', event: row.event ?? '', bytes: row.bytes ?? null, scopes: row.scopes ?? null });
    } catch {
      /* 半行/坏行跳过 */
    }
  }
  return rows.slice(-limit).reverse();
}

/** 数便签非占位有效条目：### 编号｜范围（纯 HTML 注释占位不计数） */
export function countEntries(text) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  let count = 0;
  let inEntry = false;
  let body = [];
  const flush = () => {
    if (!inEntry) return;
    const clean = body.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();
    if (clean) count += 1;
    inEntry = false;
    body = [];
  };
  for (const line of lines) {
    if (/^###\s+[A-Z]+-\d+/.test(line)) {
      flush();
      inEntry = true;
      continue;
    }
    if (inEntry) body.push(line);
  }
  flush();
  return count;
}

function resolveDataDir(root) {
  const abs = path.resolve(root);
  if (DIRECT_FILES.some((f) => fs.existsSync(path.join(abs, f)))) return abs;
  const sub = path.join(abs, 'memory');
  if (fs.existsSync(sub)) return sub;
  return abs;
}

function sanitizeDisplayPath(p) {
  const home = path.resolve(os.homedir());
  const abs = path.resolve(p);
  if (abs === home) return '~';
  if (abs.startsWith(home + path.sep)) return '~' + abs.slice(home.length).replaceAll('\\', '/');
  return abs;
}

/** 把一份工作区或全局记忆柜整理成前端要的一整包数据。纯函数，只读。 */
export function buildOverview(root, options = {}) {
  const maxCards = options.maxCards ?? DEFAULTS.maxCards;
  const maxLogRows = options.maxLogRows ?? DEFAULTS.maxLogRows;
  const mem = resolveDataDir(root);
  const hot = readSafe(path.join(mem, 'HOT.md'));
  const now = readSafe(path.join(mem, 'NOW.md'));
  const events = readSafe(path.join(mem, 'EVENTS.md'));
  const candidates = readSafe(path.join(mem, 'CANDIDATES.md'));
  const handoff = readSafe(path.join(mem, 'S0_HANDOFF.md'));
  const log = readSafe(path.join(mem, 'logs', 'inject-log.jsonl')) || readSafe(path.join(mem, 'inject-log.jsonl'));
  const logRows = parseLog(log, maxLogRows);
  const cards = parseCards(events, options.maxCardChars ?? DEFAULTS.maxCardChars).slice(0, maxCards);
  const nowItems = parseNowEntries(now);
  const pending = parseCandidates(candidates).filter((r) => !r.status || !RESOLVED_STATUS_RE.test(r.status.trim()));

  const hotClean = hot.replace(/<!--[\s\S]*?-->/g, '').trim();
  const hotEntries = countEntries(hot);

  return {
    root: sanitizeDisplayPath(root),
    exists: fs.existsSync(mem) && (fs.existsSync(path.join(mem, 'HOT.md')) || fs.existsSync(path.join(mem, 'EVENTS.md')) || fs.existsSync(path.join(mem, 'CANDIDATES.md'))),
    generatedAt: new Date().toISOString(),
    hot: { text: hotEntries > 0 || hotClean.replace(/^#.*$|^>.*$/gm, '').trim() ? hotClean : '', bytes: Buffer.byteLength(hotClean, 'utf8'), entries: hotEntries },
    now: { items: nowItems, active: nowItems.filter((n) => !n.expired).length, expired: nowItems.filter((n) => n.expired).length },
    handoff: { text: clip(handoff, 2000) },
    cards,
    pending,
    log: logRows,
    lastInject: logRows.find((r) => r.event === 'inject') ?? null,
  };
}

function normalize(raw, warn) {
  const cfg = { ...DEFAULTS, ...(raw ?? {}) };
  if (cfg.root != null && typeof cfg.root !== 'string') {
    warn('config.root 必须是字符串，已忽略');
    cfg.root = null;
  }
  if (cfg.root) {
    const rawRoot = cfg.root.startsWith('~/') ? path.join(os.homedir(), cfg.root.slice(2)) : cfg.root;
    cfg.root = path.resolve(rawRoot);
  }
  if (typeof cfg.routePath !== 'string' || !cfg.routePath.startsWith('/')) {
    warn(`config.routePath 无效，已回落默认 ${DEFAULTS.routePath}`);
    cfg.routePath = DEFAULTS.routePath;
  }
  for (const key of ['maxCards', 'maxCardChars', 'maxLogRows']) {
    const n = Number(cfg[key]);
    if (!Number.isFinite(n) || n <= 0) {
      warn(`config.${key} 必须是正数，已用默认 ${DEFAULTS[key]}`);
      cfg[key] = DEFAULTS[key];
    } else cfg[key] = Math.floor(n);
  }
  return cfg;
}

export function apply(ctx, config) {
  const warn = (msg) => {
    try {
      ctx.logger?.warn?.(`[memory-cabinet-panel] ${msg}`);
    } catch {
      /* 没有 logger 就算了 */
    }
  };
  const cfg = normalize(config, warn);

  const resolveRoot = () => {
    if (cfg.root) return cfg.root;
    const fallback = ctx.workingDirectory?.defaultDirectory;
    if (typeof fallback === 'string' && fallback) return path.resolve(fallback);
    const globalVault = process.env.MEMORY_CABINET_HOME
      ? path.resolve(process.env.MEMORY_CABINET_HOME)
      : path.join(os.homedir(), '.memory-cabinet');
    return fs.existsSync(globalVault) ? globalVault : null;
  };

  try {
    ctx.connection.register(ctx, cfg.routePath, async (endpoint) => {
      try {
        const root = resolveRoot();
        if (!root) {
          return { ok: false, error: { message: '没有工作区：请在本插件配置里写 config.root（工作区绝对路径）' } };
        }
        if (endpoint === 'overview') {
          return { ok: true, value: buildOverview(root, cfg) };
        }
        if (endpoint === 'ping') {
          return { ok: true, value: { root: sanitizeDisplayPath(root), ok: true } };
        }
        return { ok: false, error: { message: `未知操作：${String(endpoint)}` } };
      } catch (error) {
        return { ok: false, error: { message: String(error?.message ?? error) } };
      }
    });
  } catch (error) {
    warn(`路由注册失败：${String(error?.message ?? error)}`);
  }
}
