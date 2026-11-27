import fs from 'node:fs';
import path from 'node:path';
import { loadVaultConfig } from '../config.mjs';
import { atomicWriteFile, withVaultLock } from '../fs-utils.mjs';
import { resolveDataDir, sanitizeDisplayPath } from '../paths.mjs';
import {
  DEFAULT_CONFIG,
  TEMPLATE_CANDIDATES,
  TEMPLATE_EVENTS,
  TEMPLATE_HOT,
  TEMPLATE_MIGRATION,
  TEMPLATE_NOW,
  TEMPLATE_VAULT_GITIGNORE,
  TEMPLATE_VAULT_README,
} from '../templates.mjs';
import { recordAuditLog } from './helpers.mjs';

/**
 * Initialize a clean empty memory vault room at vaultRoot.
 * Never overwrites existing files unless force === true.
 */
export function initVault(vaultRoot, { force = false } = {}) {
  const dataDir = resolveDataDir(vaultRoot);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'archive'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true });

  const files = [
    ['HOT.md', TEMPLATE_HOT],
    ['NOW.md', TEMPLATE_NOW],
    ['EVENTS.md', TEMPLATE_EVENTS],
    ['CANDIDATES.md', TEMPLATE_CANDIDATES],
    ['config.json', JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n'],
    ['.gitignore', TEMPLATE_VAULT_GITIGNORE],
    ['MIGRATION.md', TEMPLATE_MIGRATION],
    ['README.md', TEMPLATE_VAULT_README],
  ];

  const created = [];
  const skipped = [];
  for (const [name, content] of files) {
    const dest = path.join(dataDir, name);
    if (!force && fs.existsSync(dest)) {
      skipped.push(name);
      continue;
    }
    atomicWriteFile(dest, content);
    created.push(name);
  }

  recordAuditLog(vaultRoot, 'init', { created, skipped });
  return {
    root: sanitizeDisplayPath(dataDir),
    absRoot: dataDir,
    created,
    skipped,
  };
}

/**
 * Update autonomy tier in config.json (conservative | semi-auto | auto).
 */
export function setAutonomyTier(vaultRoot, tier) {
  if (!['conservative', 'semi-auto', 'auto'].includes(tier)) {
    throw new Error(`无效档位：${tier}（可选 conservative / semi-auto / auto）`);
  }
  const dataDir = resolveDataDir(vaultRoot);
  return withVaultLock(dataDir, () => {
    const cfgFile = path.join(dataDir, 'config.json');
    const cfg = loadVaultConfig(vaultRoot);
    cfg.autonomy = tier;
    atomicWriteFile(cfgFile, JSON.stringify(cfg, null, 2) + '\n');
    recordAuditLog(vaultRoot, 'set-autonomy', { autonomy: tier });
    return cfg;
  });
}
