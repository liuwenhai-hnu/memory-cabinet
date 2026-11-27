// memory-cabinet-inject —— 每轮把便签、有效近况与交接注入系统提示的薄插件（v1.0）
//
// 只读：除了自己的审计日志，不改任何记忆数据。
// 支持可见范围（scopes）过滤、空占位静默、码点安全截断与全局/工作区双布局兼容。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const name = 'memory-cabinet-inject';
export const inject = ['systemPrompt'];

const DEFAULTS = {
  order: 40,
  maxHotChars: 4000,
  maxNowChars: 800,
  maxHandoffChars: 700,
  handoffSections: ['下一步', '卡外说明'],
  scopes: ['all', 'main', 'critical'],
  useGlobalVault: false,
  allowAnyCwd: false,
  log: true,
};
const CLIP_SUFFIX = '\n…（已截断）';
const LOG_MAX_BYTES = 256 * 1024;
const DIRECT_FILES = ['HOT.md', 'EVENTS.md', 'CANDIDATES.md', 'NOW.md', 'config.json'];

const readSafe = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

const stripComments = (text) =>
  String(text ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r\n/g, '\n');

/** 按字符（码点）截断，后缀算在预算里，不会切出半个 emoji。 */
export function clip(text, limit) {
  const body = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!body || !(limit > 0) || Array.from(body).length <= limit) return body;
  const chars = Array.from(body);
  if (limit <= Array.from(CLIP_SUFFIX).length) return chars.slice(0, limit).join('');
  return chars.slice(0, limit - Array.from(CLIP_SUFFIX).length).join('') + CLIP_SUFFIX;
}

/** 按可见范围过滤便签条目，并剔除纯注释占位条目；兼容无 ### 条目标题的简单文本。 */
export function filterHotByScope(text, scopes = DEFAULTS.scopes) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n');
  if (!raw.trim()) return '';
  const allow = new Set((scopes ?? []).map((s) => String(s).trim()).filter(Boolean));
  const lines = raw.split('\n');
  const entries = [];
  let current = null;

  const flush = () => {
    if (!current) return;
    const cleanBody = stripComments(current.bodyLines.join('\n')).trim();
    if (cleanBody) {
      entries.push({ ...current, cleanBody });
    }
    current = null;
  };

  const validScopes = new Set(['all', 'main', 'critical']);
  let sawHeading = false;
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      flush();
      continue;
    }
    const m = /^###\s+([A-Z]+-\d+)\s*(?:[｜|](.*))?$/.exec(line);
    if (m) {
      sawHeading = true;
      flush();
      const parts = (m[2] ?? '').split(/[｜|]/).map((s) => s.trim()).filter(Boolean);
      const declared = parts.filter((p) => validScopes.has(p));
      const scopes = declared.length ? declared : parts[0] ? [parts[0]] : [];
      current = { id: m[1], scope: scopes[0] ?? '', scopes, rawHeading: line, bodyLines: [] };
      continue;
    }
    if (current) current.bodyLines.push(line);
  }
  flush();

  if (sawHeading) {
    const kept = entries.filter((e) => (e.scopes.length ? e.scopes.some((s) => allow.has(s)) : allow.has(e.scope)));
    if (!kept.length) return '';
    return kept.map((e) => `${e.rawHeading.trim()}\n${e.cleanBody}`).join('\n\n').trim();
  }

  const meaningful = stripComments(raw)
    .split('\n')
    .filter((l) => l.trim() && !/^#\s+/.test(l) && !/^>\s*/.test(l))
    .join('\n')
    .trim();
  return meaningful ? stripComments(raw).trim() : '';
}

function localDateYMD(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 从 NOW.md 只取尚未到 review_by 复核日且非空占位的条目。 */
export function parseActiveNow(text, nowDate = new Date()) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n');
  if (!raw.trim()) return '';
  const todayStr = localDateYMD(nowDate);
  const kept = [];
  let current = null;

  const flush = () => {
    if (!current) return;
    const cleanBody = stripComments(current.bodyLines.join('\n')).trim();
    const expired = Boolean(current.reviewBy && current.reviewBy < todayStr);
    if (cleanBody && !expired) {
      kept.push(`${current.heading}\n${cleanBody}`);
    }
    current = null;
  };

  for (const line of raw.split('\n')) {
    const m = /^###\s+(N-\d+)\s*(?:[｜|](.*))?$/.exec(line);
    if (m) {
      flush();
      const parts = (m[2] ?? '').split(/[｜|]/).map((s) => s.trim());
      let reviewBy = '';
      for (const p of parts) {
        const rm = /^review_by\s*:\s*(\d{4}-\d{2}-\d{2})$/i.exec(p);
        if (rm) reviewBy = rm[1];
      }
      current = { heading: line.trim(), reviewBy, bodyLines: [] };
      continue;
    }
    if (current) current.bodyLines.push(line);
  }
  flush();
  return kept.join('\n\n').trim();
}

/** 从交接卡里只取指定小节：标题必须精确相等，或以「（」「(」「空格」开头。 */
export function handoffOnly(text, titles) {
  const wanted = (titles ?? []).map((t) => String(t).trim()).filter(Boolean);
  const out = [];
  let take = false;
  for (const line of stripComments(text).split('\n')) {
    const heading = /^##\s*(.*)$/.exec(line);
    if (heading) {
      const title = heading[1].trim();
      take = wanted.some(
        (t) => title === t || title.startsWith(t + '（') || title.startsWith(t + '(') || title.startsWith(t + ' ')
      );
    }
    if (take) out.push(line);
  }
  return out.join('\n').trim();
}

function inside(root, cwd) {
  if (typeof cwd !== 'string' || !cwd) return true;
  const rel = path.relative(path.resolve(root), path.resolve(cwd));
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

function agentCwd(agent) {
  const cwd = agent?.session?.header?.cwd;
  return typeof cwd === 'string' && cwd ? cwd : null;
}

function resolveDataDir(root) {
  const abs = path.resolve(root);
  if (DIRECT_FILES.some((f) => fs.existsSync(path.join(abs, f)))) return abs;
  const sub = path.join(abs, 'memory');
  if (fs.existsSync(sub)) return sub;
  return abs;
}

function appendLog(dataDir, root, bytes) {
  const logsDir = path.join(dataDir, 'logs');
  const useLogsSub = fs.existsSync(logsDir) && !fs.existsSync(path.join(dataDir, 'inject-log.jsonl'));
  const targetDir = useLogsSub ? logsDir : dataDir;
  const file = path.join(targetDir, 'inject-log.jsonl');
  try {
    if (fs.statSync(file).size > LOG_MAX_BYTES) {
      fs.renameSync(file, path.join(targetDir, 'inject-log.1.jsonl'));
    }
  } catch {
    /* 没有旧日志，正常 */
  }
  const home = path.resolve(os.homedir());
  const absRoot = path.resolve(root);
  const safeRoot = absRoot === home ? '~' : absRoot.startsWith(home + path.sep) ? '~' + absRoot.slice(home.length) : absRoot;
  fs.appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), event: 'inject', bytes, root: safeRoot }) + '\n', 'utf8');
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
  for (const key of ['maxHotChars', 'maxNowChars', 'maxHandoffChars']) {
    const n = Number(cfg[key]);
    if (!Number.isFinite(n) || n <= 0) {
      warn(`config.${key} 必须是正数，已用默认 ${DEFAULTS[key]}`);
      cfg[key] = DEFAULTS[key];
    } else cfg[key] = Math.floor(n);
  }
  const order = Number(cfg.order);
  if (cfg.order == null || cfg.order === '' || !Number.isFinite(order)) {
    warn(`config.order 必须是有限数，已用默认 ${DEFAULTS.order}`);
    cfg.order = DEFAULTS.order;
  } else cfg.order = order;
  for (const arrKey of ['handoffSections', 'scopes']) {
    if (!Array.isArray(cfg[arrKey]) || !cfg[arrKey].every((s) => typeof s === 'string' && s.trim())) {
      warn(`config.${arrKey} 必须是字符串数组，已用默认值`);
      cfg[arrKey] = DEFAULTS[arrKey];
    }
  }
  for (const boolKey of ['log', 'useGlobalVault', 'allowAnyCwd']) {
    if (typeof cfg[boolKey] !== 'boolean') {
      warn(`config.${boolKey} 必须是布尔值，已用默认 ${DEFAULTS[boolKey]}`);
      cfg[boolKey] = DEFAULTS[boolKey];
    }
  }
  return cfg;
}

export function apply(ctx, config) {
  const warn = (msg) => {
    try {
      ctx.logger?.warn?.(`[memory-cabinet-inject] ${msg}`);
    } catch {
      /* 没有 logger 就算了 */
    }
  };
  const cfg = normalize(config, warn);

  ctx.effect(
    () =>
      ctx.systemPrompt.section({
        name: 'memory-cabinet:hot',
        order: cfg.order,
        text: (args) => {
          try {
            const cwd = agentCwd(args?.agent);
            let root = cfg.root ?? (cwd ? path.resolve(cwd) : null);
            if (!root && cfg.useGlobalVault) {
              root = process.env.MEMORY_CABINET_HOME
                ? path.resolve(process.env.MEMORY_CABINET_HOME)
                : path.join(os.homedir(), '.memory-cabinet');
            }
            if (!root) return '';
            if (cfg.root && !cfg.allowAnyCwd && !inside(cfg.root, cwd)) return '';

            let dataDir = resolveDataDir(root);
            if (!fs.existsSync(path.join(dataDir, 'HOT.md')) && !fs.existsSync(path.join(dataDir, 'S0_HANDOFF.md')) && cfg.useGlobalVault && !cfg.root) {
              const globalVault = process.env.MEMORY_CABINET_HOME
                ? path.resolve(process.env.MEMORY_CABINET_HOME)
                : path.join(os.homedir(), '.memory-cabinet');
              if (fs.existsSync(globalVault)) dataDir = resolveDataDir(globalVault);
            }

            const hotRaw = readSafe(path.join(dataDir, 'HOT.md'));
            const nowRaw = readSafe(path.join(dataDir, 'NOW.md'));
            const cwdHandoff = cwd
              ? readSafe(path.join(cwd, '.memory', 'S0_HANDOFF.md')) || readSafe(path.join(cwd, 'memory', 'S0_HANDOFF.md'))
              : '';
            const handRaw = cwdHandoff || readSafe(path.join(dataDir, 'S0_HANDOFF.md'));
            if (!hotRaw && !nowRaw && !handRaw) return '';

            const hot = clip(filterHotByScope(hotRaw, cfg.scopes), cfg.maxHotChars);
            const now = clip(parseActiveNow(nowRaw), cfg.maxNowChars);
            const hand = clip(handoffOnly(handRaw, cfg.handoffSections), cfg.maxHandoffChars);

            const parts = [];
            if (hot) parts.push(`【记忆柜·便签】\n${hot}`);
            if (now) parts.push(`【记忆柜·近况】\n${now}`);
            if (hand) parts.push(`【记忆柜·交接】\n${hand}`);
            const body = parts.join('\n\n');
            if (!body) return '';

            if (cfg.log) {
              try {
                appendLog(dataDir, root, Buffer.byteLength(body, 'utf8'));
              } catch {
                /* 日志失败不影响注入 */
              }
            }
            return body;
          } catch (error) {
            warn(`注入失败：${String(error?.message ?? error)}`);
            return '';
          }
        },
      }),
    '记忆柜：每轮注入便签、近况与交接'
  );
}
