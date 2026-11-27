import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_VAULT_DIR_NAME = '.memory-cabinet';

const DIRECT_MARKER_FILES = ['HOT.md', 'EVENTS.md', 'CANDIDATES.md', 'NOW.md', 'config.json'];

/**
 * Resolve the vault root directory.
 * Priority: explicit root -> MEMORY_CABINET_HOME -> legacy <cwd>/memory (optional) -> ~/.memory-cabinet
 */
export function resolveVaultRoot({ root, cwd, env = process.env, preferLegacyCwd = false } = {}) {
  if (typeof root === 'string' && root.trim()) {
    return path.resolve(expandHome(root.trim()));
  }
  const envHome = env?.MEMORY_CABINET_HOME;
  if (typeof envHome === 'string' && envHome.trim()) {
    return path.resolve(expandHome(envHome.trim()));
  }
  if (preferLegacyCwd && typeof cwd === 'string' && cwd.trim()) {
    const legacy = path.join(path.resolve(cwd), 'memory');
    if (fs.existsSync(path.join(legacy, 'HOT.md')) || fs.existsSync(path.join(legacy, 'EVENTS.md'))) {
      return path.resolve(cwd);
    }
  }
  return path.join(os.homedir(), DEFAULT_VAULT_DIR_NAME);
}

/**
 * Expand a leading ~ to os.homedir().
 */
export function expandHome(inputPath) {
  if (typeof inputPath !== 'string') return inputPath;
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

/**
 * Resolve the actual data directory containing HOT.md / EVENTS.md / CANDIDATES.md.
 * Supports both flat vault (~/.memory-cabinet/HOT.md) and legacy DSH layout (<root>/memory/HOT.md).
 */
export function resolveDataDir(vaultRoot) {
  const resolved = path.resolve(vaultRoot);
  if (DIRECT_MARKER_FILES.some((f) => fs.existsSync(path.join(resolved, f)))) {
    return resolved;
  }
  const nestedMemory = path.join(resolved, 'memory');
  if (fs.existsSync(nestedMemory) && fs.statSync(nestedMemory).isDirectory()) {
    return nestedMemory;
  }
  return resolved;
}

/**
 * Resolve a file inside the vault data directory (or logs subdirectory).
 */
export function vaultFile(vaultRoot, fileName) {
  const dataDir = resolveDataDir(vaultRoot);
  return path.join(dataDir, fileName);
}

/**
 * Resolve where logs should be stored.
 * Uses <dataDir>/logs/<name> in new flat vaults, or <dataDir>/<name> if legacy inject-log.jsonl already lives at root.
 */
export function resolveLogFile(vaultRoot, logName = 'inject-log.jsonl') {
  const dataDir = resolveDataDir(vaultRoot);
  const directLegacy = path.join(dataDir, logName);
  const nestedLogsDir = path.join(dataDir, 'logs');
  if (fs.existsSync(directLegacy) && !fs.existsSync(nestedLogsDir)) {
    return directLegacy;
  }
  return path.join(nestedLogsDir, logName);
}

/**
 * Resolve optional project-local S0_HANDOFF.md without polluting the global personal vault.
 */
export function resolveHandoffPath({ projectDir, vaultRoot } = {}) {
  const candidates = [];
  if (typeof projectDir === 'string' && projectDir.trim()) {
    const absProj = path.resolve(projectDir.trim());
    candidates.push(path.join(absProj, '.memory', 'S0_HANDOFF.md'));
    candidates.push(path.join(absProj, 'memory', 'S0_HANDOFF.md'));
  }
  if (vaultRoot) {
    candidates.push(path.join(resolveDataDir(vaultRoot), 'S0_HANDOFF.md'));
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Check whether cwd is equal to or inside root (blocks cross-workspace leakage).
 */
export function isInsideRoot(root, cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) return true;
  const rel = path.relative(path.resolve(root), path.resolve(cwd));
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

/**
 * Replace leading os.homedir() with ~ so reports/logs/UI never leak OS username paths.
 */
export function sanitizeDisplayPath(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return '';
  const home = path.resolve(os.homedir());
  const resolved = path.resolve(targetPath);
  if (resolved === home) return '~';
  if (resolved.startsWith(home + path.sep)) {
    return '~' + resolved.slice(home.length).replaceAll('\\', '/');
  }
  return targetPath.replaceAll('\\', '/');
}
