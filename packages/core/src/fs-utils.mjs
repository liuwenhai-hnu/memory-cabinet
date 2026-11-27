import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CLIP_SUFFIX = '\n…（已截断）';
export const DEFAULT_LOG_MAX_BYTES = 256 * 1024;

/**
 * Escape literal strings before interpolating into a RegExp constructor.
 */
export function escapeRegExp(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizePathForError(p) {
  const home = path.resolve(os.homedir());
  const abs = path.resolve(p);
  if (abs === home) return '~';
  if (abs.startsWith(home + path.sep)) return '~' + abs.slice(home.length).replaceAll('\\', '/');
  return abs;
}

/**
 * Safe UTF-8 file read returning '' when missing or unreadable.
 */
export function readSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

/**
 * Strip HTML comments (<!-- ... -->) cleanly for empty-template checks and context injection.
 */
export function stripHtmlComments(text) {
  return String(text ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r\n/g, '\n');
}

/**
 * Clip text by Unicode codepoints so multi-byte emoji are never split mid-surrogate.
 * The suffix length is included inside `limit`.
 */
export function clipCodepoints(text, limit, suffix = CLIP_SUFFIX) {
  const body = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!body || !(limit > 0)) return body ? '' : '';
  const chars = Array.from(body);
  if (chars.length <= limit) return body;
  const suffixChars = Array.from(suffix);
  if (limit <= suffixChars.length) return chars.slice(0, limit).join('');
  return chars.slice(0, limit - suffixChars.length).join('') + suffix;
}

/**
 * Atomically write UTF-8 text via a sibling temporary file + rename.
 */
export function atomicWriteFile(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const rand = crypto.randomBytes(4).toString('hex');
  const tmp = path.join(dir, `.${path.basename(filePath)}.tmp.${process.pid}.${rand}`);
  let fd = null;
  try {
    fd = fs.openSync(tmp, 'w', 0o600);
    fs.writeFileSync(fd, String(content ?? ''), 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, filePath);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore close error */
      }
    }
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      /* ignore cleanup error */
    }
    throw err;
  }
}

function sleepSync(ms) {
  const buf = new SharedArrayBuffer(4);
  const view = new Int32Array(buf);
  Atomics.wait(view, 0, 0, Math.max(1, ms));
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/**
 * Acquire an exclusive advisory lock file (.cabinet.lock) around multi-file mutations.
 * Recovers stale locks safely using ownership tokens so concurrent waiters cannot unlink live locks.
 */
export function withVaultLock(dataDir, fn, { timeoutMs = 5000, staleMs = 30000 } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const lockPath = path.join(dataDir, '.cabinet.lock');
  const token = crypto.randomBytes(8).toString('hex');
  const start = Date.now();
  let acquired = false;

  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token, ts: Date.now() }), 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        const raw = fs.readFileSync(lockPath, 'utf8');
        const info = JSON.parse(raw);
        const stat = fs.statSync(lockPath);
        const age = Date.now() - (Number(info?.ts) || stat.mtimeMs);
        const stale = age > staleMs || (info?.pid && !isProcessAlive(info.pid) && age > 200);
        if (stale) {
          // Only unlink if the file on disk still matches the stale lock we observed
          const recheck = fs.readFileSync(lockPath, 'utf8');
          if (recheck === raw) {
            try {
              fs.unlinkSync(lockPath);
            } catch {
              /* another waiter unlinked concurrently */
            }
          }
          continue;
        }
      } catch {
        try {
          const stat = fs.statSync(lockPath);
          if (Date.now() - stat.mtimeMs > staleMs) {
            try {
              fs.unlinkSync(lockPath);
            } catch {
              /* ignore race */
            }
            continue;
          }
        } catch {
          continue;
        }
      }

      if (Date.now() - start >= timeoutMs) {
        throw new Error(`无法获取记忆柜写锁（超时 ${timeoutMs}ms）：${sanitizePathForError(lockPath)}`);
      }
      sleepSync(25);
    }
  }

  try {
    return fn();
  } finally {
    try {
      const current = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      if (current?.token === token) {
        fs.unlinkSync(lockPath);
      }
    } catch {
      /* ignore if lock already cleared */
    }
  }
}

/**
 * Append a JSON record to a JSONL file, rotating to .1.jsonl once exceeding maxBytes.
 */
export function appendRotatingJsonl(filePath, record, maxBytes = DEFAULT_LOG_MAX_BYTES) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  try {
    if (fs.statSync(filePath).size > maxBytes) {
      const ext = path.extname(filePath);
      const base = ext ? filePath.slice(0, -ext.length) : filePath;
      fs.renameSync(filePath, `${base}.1${ext}`);
    }
  } catch {
    /* first log entry */
  }
  fs.appendFileSync(filePath, JSON.stringify(record) + '\n', 'utf8');
}

/**
 * Format local YYYY-MM-DD date string.
 */
export function formatDateYMD(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Format local YYYY-MM-DD HH:MM timestamp string.
 */
export function formatDateTimeLocal(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${formatDateYMD(d)} ${hh}:${mm}`;
}
