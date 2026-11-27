#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const SUITES = [
  'test/core.test.mjs',
  'test/mcp.test.mjs',
  'test/ui.test.mjs',
  'adapters/dsh/memory-cabinet-inject/test/selftest.mjs',
  'adapters/dsh/memory-cabinet-panel/test/selftest.mjs',
];

let failed = 0;
for (const suite of SUITES) {
  const abs = path.resolve(suite);
  console.log(`\n=== Running ${suite} ===`);
  const res = spawnSync(process.execPath, [abs], { stdio: 'inherit' });
  if (res.status !== 0) {
    failed += 1;
    console.error(`FAILED: ${suite} (exit ${res.status})`);
  }
}

if (failed > 0) {
  console.error(`\n${failed} suite(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${SUITES.length} suites passed.`);
