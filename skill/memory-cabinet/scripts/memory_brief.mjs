#!/usr/bin/env node
// 记忆柜 · 简报（兼容旧版 CLI 参数：node memory_brief.mjs <关键词...> [--brief] [--deep] [--root <dir>] [--limit 5]）
import fs from 'node:fs';
import path from 'node:path';
import { resolveDataDir, resolveVaultRoot, searchVault } from '../../../packages/core/src/index.mjs';

const USAGE = '用法：node memory_brief.mjs <关键词...> [--brief] [--deep] [--include-superseded] [--root <dir>] [--limit 5]';
const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));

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
  argv.splice(rootIdx, 2);
}

let limit = 5;
const limitIdx = argv.indexOf('--limit');
if (limitIdx >= 0) {
  const raw = argv[limitIdx + 1];
  const parsed = /^\d+$/.test(String(raw ?? '')) ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    console.error('--limit 需要一个正整数');
    console.error(USAGE);
    process.exit(2);
  }
  limit = parsed;
  argv.splice(limitIdx, 2);
}

const keywords = argv.filter((a) => !a.startsWith('--') && a.trim());
if (!keywords.length) {
  console.error(USAGE);
  process.exit(2);
}

const vaultRoot = resolveVaultRoot({ root, cwd: process.cwd(), preferLegacyCwd: !root });
const dataDir = resolveDataDir(vaultRoot);
if (!fs.existsSync(dataDir)) {
  console.error(`未找到记忆柜目录 ${dataDir}`);
  process.exit(2);
}

const hits = searchVault(vaultRoot, {
  keywords,
  limit,
  deep: flags.has('--deep'),
  includeSuperseded: flags.has('--include-superseded'),
});

if (flags.has('--brief')) {
  if (!hits.length) console.log('无命中');
  else console.log(`命中 ${hits.length} 条：${hits.map((h) => `[${h.id}] ${h.file}:${h.line}`).join('，')}`);
} else if (!hits.length) {
  console.log('（无命中）');
} else {
  for (const h of hits) {
    console.log(`[${h.id}] ${h.title} (${h.file}:${h.line})\n  ${h.snippet}`);
  }
}
