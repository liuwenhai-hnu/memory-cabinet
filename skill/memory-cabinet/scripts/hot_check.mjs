#!/usr/bin/env node
// 记忆柜 · 巡检脚本（兼容旧版 hot_check.mjs，升级为全库一致性检查）
import path from 'node:path';
import { auditVault, resolveVaultRoot } from '../../../packages/core/src/index.mjs';

const USAGE = '用法：node hot_check.mjs [--root <dir>] [--limit 3000] [--stale-days 7]';
const argv = process.argv.slice(2);

let root = null;
const rootIdx = argv.indexOf('--root');
if (rootIdx >= 0) {
  const value = argv[rootIdx + 1];
  if (!value || value.startsWith('--')) {
    console.error('--root 需要一个目录参数');
    console.error(USAGE);
    process.exit(2);
  }
  root = path.resolve(value);
}

let limitHotChars;
const limitIdx = argv.indexOf('--limit');
if (limitIdx >= 0) {
  const raw = argv[limitIdx + 1];
  const parsed = /^\d+$/.test(String(raw ?? '')) ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    console.error('--limit 需要一个正整数');
    console.error(USAGE);
    process.exit(2);
  }
  limitHotChars = parsed;
}

let staleDays;
const staleIdx = argv.indexOf('--stale-days');
if (staleIdx >= 0) {
  const raw = argv[staleIdx + 1];
  const parsed = /^\d+$/.test(String(raw ?? '')) ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isFinite(parsed) || parsed < 0) {
    console.error('--stale-days 需要一个非负整数');
    console.error(USAGE);
    process.exit(2);
  }
  staleDays = parsed;
}

const vaultRoot = resolveVaultRoot({ root, cwd: process.cwd(), preferLegacyCwd: !root });
const res = auditVault(vaultRoot, { limitHotChars, staleDays });

console.log(
  `便签 ${res.stats.hotChars}/${res.stats.hotLimit} 字，${res.stats.hotEntries} 条有效` +
  (res.stats.hotPlaceholders ? `（另有 ${res.stats.hotPlaceholders} 条模板占位）` : '')
);
for (const e of res.errors) console.log('✗ ' + e);
for (const w of res.warnings) console.log('! ' + w);
if (res.ok) console.log('✓ 通过');
process.exit(res.ok ? 0 : 1);
