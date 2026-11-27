import fs from 'node:fs';
import path from 'node:path';
import { auditVault } from '../audit.mjs';
import { atomicWriteFile, readSafe, withVaultLock } from '../fs-utils.mjs';
import { resolveDataDir, sanitizeDisplayPath } from '../paths.mjs';
import { isVaultFilePlaceholderOnly, recordAuditLog } from './helpers.mjs';
import { initVault } from './vault-init.mjs';

/**
 * Safely migrate existing DSH memory files into the unified vault.
 * Creates .bak backups if destination already contains non-placeholder data.
 */
export function migrateFromDsh(vaultRoot, { fromDir, force = false } = {}) {
  if (!fromDir || !String(fromDir).trim()) {
    throw new Error('请通过 --from 指定旧 DSH 工作区或 memory/ 目录路径');
  }
  const absFrom = path.resolve(fromDir);
  const srcDir =
    fs.existsSync(path.join(absFrom, 'HOT.md')) || fs.existsSync(path.join(absFrom, 'EVENTS.md'))
      ? absFrom
      : path.join(absFrom, 'memory');

  if (!fs.existsSync(srcDir)) {
    throw new Error(`未在 ${fromDir} 找到 HOT.md 或 memory/ 目录`);
  }

  const destDir = resolveDataDir(vaultRoot);
  if (path.resolve(srcDir) === path.resolve(destDir)) {
    throw new Error('源目录与目标记忆柜目录相同，无需迁移');
  }

  // Ensure destination room is initialized first
  initVault(vaultRoot, { force: false });

  return withVaultLock(destDir, () => {
    const filesToCopy = ['HOT.md', 'NOW.md', 'EVENTS.md', 'CANDIDATES.md', 'S0_HANDOFF.md'];
    const copied = [];
    const backedUp = [];
    const skipped = [];

    // Pre-check non-placeholder conflicts before writing anything
    if (!force) {
      const conflicts = [];
      for (const name of filesToCopy) {
        const srcFile = path.join(srcDir, name);
        const destFile = path.join(destDir, name);
        if (!fs.existsSync(srcFile) || !fs.existsSync(destFile)) continue;
        const destText = readSafe(destFile);
        if (!isVaultFilePlaceholderOnly(name, destText)) {
          conflicts.push(name);
        }
      }
      if (conflicts.length > 0) {
        throw new Error(
          `目标记忆柜以下文件已包含真实数据（${conflicts.join(', ')}）。如确认覆盖并先备份旧文件，请加 --force`
        );
      }
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    for (const name of filesToCopy) {
      const srcFile = path.join(srcDir, name);
      if (!fs.existsSync(srcFile)) {
        skipped.push(name);
        continue;
      }
      const destFile = path.join(destDir, name);
      if (fs.existsSync(destFile) && !isVaultFilePlaceholderOnly(name, readSafe(destFile))) {
        const bakFile = `${destFile}.bak.${stamp}`;
        atomicWriteFile(bakFile, readSafe(destFile));
        backedUp.push(path.basename(bakFile));
      }
      atomicWriteFile(destFile, readSafe(srcFile));
      copied.push(name);
    }

    // Copy archive/ files if present
    const srcArchive = path.join(srcDir, 'archive');
    const copiedArchive = [];
    const copyFileIntoArchive = (sPath, relArchivePath) => {
      const dPath = path.join(destDir, 'archive', relArchivePath);
      if (!fs.existsSync(dPath) || force) {
        fs.mkdirSync(path.dirname(dPath), { recursive: true });
        fs.copyFileSync(sPath, dPath);
        copiedArchive.push(relArchivePath.replaceAll('\\', '/'));
      }
    };
    if (fs.existsSync(srcArchive) && fs.statSync(srcArchive).isDirectory()) {
      const walkCopy = (curSrc, relPrefix) => {
        for (const entry of fs.readdirSync(curSrc, { withFileTypes: true })) {
          const sPath = path.join(curSrc, entry.name);
          const rPath = relPrefix ? path.join(relPrefix, entry.name) : entry.name;
          if (entry.isDirectory()) {
            walkCopy(sPath, rPath);
          } else {
            copyFileIntoArchive(sPath, rPath);
          }
        }
      };
      walkCopy(srcArchive, '');
    }

    // Preserve extra legacy DSH files (e.g. CORE.md, CONFLICTS.md, INDEX.md, PROFILE.md) in archive/dsh-legacy/
    const coreSet = new Set([...filesToCopy, 'config.json', 'MIGRATION.md']);
    const skipDirs = new Set(['archive', 'logs', 'runtime', 'node_modules', 'backups', 'exports']);
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.isDirectory()) {
        if (entry.isDirectory() && skipDirs.has(entry.name)) continue;
        continue;
      }
      if (coreSet.has(entry.name)) continue;
      copyFileIntoArchive(path.join(srcDir, entry.name), path.join('dsh-legacy', 'memory', entry.name));
    }
    if (path.resolve(absFrom) !== path.resolve(srcDir)) {
      for (const entry of fs.readdirSync(absFrom, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.isDirectory()) continue;
        if (!/\.(md|txt|json|jsonl)$/i.test(entry.name)) continue;
        copyFileIntoArchive(path.join(absFrom, entry.name), path.join('dsh-legacy', entry.name));
      }
    }

    recordAuditLog(vaultRoot, 'migrate', {
      from: sanitizeDisplayPath(srcDir),
      copied,
      copiedArchive,
      backedUp,
    });

    return {
      from: sanitizeDisplayPath(srcDir),
      to: sanitizeDisplayPath(destDir),
      copied,
      copiedArchive,
      backedUp,
      skipped,
      audit: auditVault(vaultRoot),
    };
  });
}
