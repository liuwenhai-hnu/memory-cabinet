import path from 'node:path';
import { readSafe } from './fs-utils.mjs';
import { resolveDataDir } from './paths.mjs';
import { DEFAULT_CONFIG } from './templates.mjs';

export const AUTONOMY_TIERS = new Set(['conservative', 'semi-auto', 'auto']);

/**
 * Load and normalize vault config.json with safe defaults.
 */
export function loadVaultConfig(vaultRoot) {
  const dataDir = resolveDataDir(vaultRoot);
  const file = path.join(dataDir, 'config.json');
  const rawText = readSafe(file);
  if (!rawText) return { ...DEFAULT_CONFIG };
  try {
    const parsed = JSON.parse(rawText);
    const cfg = { ...DEFAULT_CONFIG, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
    if (!AUTONOMY_TIERS.has(cfg.autonomy)) cfg.autonomy = DEFAULT_CONFIG.autonomy;
    for (const key of ['maxHotChars', 'maxNowChars', 'maxHandoffChars', 'candidateStaleDays', 'defaultNowDays']) {
      const n = Number(cfg[key]);
      cfg[key] = Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_CONFIG[key];
    }
    return cfg;
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}
