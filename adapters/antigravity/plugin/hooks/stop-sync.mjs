import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

async function loadCore() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, 'packages/core/src/index.mjs'),
    path.resolve(here, 'core/index.mjs'),
    path.resolve(here, '../runtime/packages/core/src/index.mjs'),
    path.resolve(here, '../runtime/core/index.mjs'),
    path.resolve(here, '../../../../packages/core/src/index.mjs'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return import(pathToFileURL(c).href);
    }
  }
  return null;
}

async function main() {
  const rawInput = readStdin();
  let payload = {};
  try {
    if (rawInput.trim()) payload = JSON.parse(rawInput);
  } catch {
    payload = {};
  }

  const core = await loadCore();
  if (!core) {
    process.stdout.write('{}');
    return;
  }

  const projectDir =
    (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) ||
    payload.cwd ||
    process.cwd();

  const vaultRoot = core.resolveVaultRoot({ cwd: projectDir });
  const dataDir = core.resolveDataDir(vaultRoot);
  if (!fs.existsSync(path.join(dataDir, 'HOT.md'))) {
    process.stdout.write('{}');
    return;
  }

  const isDefaultGlobalVault =
    path.resolve(vaultRoot) === path.resolve(path.join(os.homedir(), '.memory-cabinet'));

  try {
    core.syncTurnBatch({
      vaultRoot,
      transcriptPath: payload.transcriptPath,
      conversationId: payload.conversationId,
      syncCodex: isDefaultGlobalVault,
      codexMaxFiles: 3,
    });
  } catch {
    /* keep Stop hook non-blocking and never trigger decision:"continue" */
  }

  process.stdout.write('{}');
}

main().catch(() => {
  process.stdout.write('{}');
});
