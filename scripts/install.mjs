#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { atomicWriteFile, initVault, readSafe, resolveVaultRoot, sanitizeDisplayPath } from '../packages/core/src/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function copyDirRecursive(src, dest, { modeOverrides = {}, clean = false } = {}) {
  if (clean) {
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || entry.name === 'node_modules') continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath, { modeOverrides });
    } else {
      fs.copyFileSync(srcPath, destPath);
      if (entry.name.endsWith('.sh') || modeOverrides[entry.name]) {
        fs.chmodSync(destPath, 0o755);
      }
    }
  }
}

/**
 * Install a self-contained runtime bundle into <targetDir> so Antigravity/Codex
 * keep working even if the source repository is moved later.
 */
export function installRuntimeBundle(targetDir) {
  const pkgDest = path.join(targetDir, 'packages');
  fs.rmSync(pkgDest, { recursive: true, force: true });
  copyDirRecursive(path.join(REPO_ROOT, 'packages'), pkgDest);

  atomicWriteFile(
    path.join(targetDir, 'cli.mjs'),
    `#!/usr/bin/env node\nimport { fileURLToPath, pathToFileURL } from 'node:url';\nimport path from 'node:path';\nconst target = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'packages/core/cli.mjs');\nprocess.argv[1] = target;\nawait import(pathToFileURL(target).href);\n`
  );
  atomicWriteFile(
    path.join(targetDir, 'mcp-server.mjs'),
    `#!/usr/bin/env node\nimport { startMcpServer } from './packages/mcp-server/index.mjs';\nstartMcpServer().catch((err) => {\n  process.stderr.write('[memory-cabinet-mcp] ' + (err?.stack || err) + '\\n');\n  process.exit(1);\n});\n`
  );
  atomicWriteFile(
    path.join(targetDir, 'ui-server.mjs'),
    `#!/usr/bin/env node\nimport { startUiCli } from './packages/ui/server.mjs';\nstartUiCli().catch((err) => {\n  console.error(err?.message || String(err));\n  process.exit(1);\n});\n`
  );
  fs.copyFileSync(
    path.join(REPO_ROOT, 'adapters/antigravity/plugin/hooks/session-start.mjs'),
    path.join(targetDir, 'session-start.mjs')
  );
  fs.copyFileSync(
    path.join(REPO_ROOT, 'adapters/antigravity/plugin/hooks/stop-sync.mjs'),
    path.join(targetDir, 'stop-sync.mjs')
  );
  fs.chmodSync(path.join(targetDir, 'cli.mjs'), 0o755);
  fs.chmodSync(path.join(targetDir, 'mcp-server.mjs'), 0o755);
  fs.chmodSync(path.join(targetDir, 'ui-server.mjs'), 0o755);
  fs.chmodSync(path.join(targetDir, 'stop-sync.mjs'), 0o755);
  return sanitizeDisplayPath(targetDir);
}

/**
 * Install Antigravity plugin bundle into ~/.gemini/config/plugins/memory-cabinet/
 * without ever modifying ~/.gemini/config/config.json.
 */
export function installAntigravityPlugin({ homeDir = os.homedir() } = {}) {
  const pluginSrc = path.join(REPO_ROOT, 'adapters/antigravity/plugin');
  const pluginDest = path.join(homeDir, '.gemini', 'config', 'plugins', 'memory-cabinet');
  copyDirRecursive(pluginSrc, pluginDest, { clean: true });
  installRuntimeBundle(path.join(pluginDest, 'runtime'));
  return {
    pluginDir: sanitizeDisplayPath(pluginDest),
    absPluginDir: pluginDest,
  };
}

function parseTomlHeader(line) {
  // Match [table] or [[array_of_tables]] with optional trailing # comment (ignoring strings)
  const trimmed = line.trim();
  if (!trimmed.startsWith('[')) return null;
  let inQuote = false;
  let quoteChar = '';
  let depth = 0;
  let endIdx = -1;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (inQuote) {
      if (ch === '\\') i += 1;
      else if (ch === quoteChar) inQuote = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = true;
      quoteChar = ch;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }
  if (endIdx < 0) return null;
  const after = trimmed.slice(endIdx + 1).trim();
  if (after && !after.startsWith('#')) return null;

  let inner = trimmed.slice(0, endIdx + 1);
  if (inner.startsWith('[[') && inner.endsWith(']]')) {
    inner = inner.slice(2, -2).trim();
  } else if (inner.startsWith('[') && inner.endsWith(']')) {
    inner = inner.slice(1, -1).trim();
  } else {
    return null;
  }
  // Normalize quoted segments like mcp_servers."memory_cabinet" -> mcp_servers.memory_cabinet
  return inner
    .split('.')
    .map((seg) => seg.trim().replace(/^["'](.*)["']$/, '$1'))
    .join('.');
}

function shellDoubleQuote(value, { escapeDollar = false } = {}) {
  let out = String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/`/g, '\\`');
  if (escapeDollar) out = out.replace(/\$/g, '\\$');
  return out;
}

/**
 * Idempotently upsert [mcp_servers.memory_cabinet] into Codex config.toml with .bak backup.
 */
export function upsertCodexConfigToml(tomlPath, { mcpRuntimePath = '$HOME/.memory-cabinet/runtime/mcp-server.mjs' } = {}) {
  const existing = readSafe(tomlPath);
  const safePath = mcpRuntimePath.startsWith('$HOME/')
    ? `$HOME/${shellDoubleQuote(mcpRuntimePath.slice('$HOME/'.length), { escapeDollar: true })}`
    : shellDoubleQuote(mcpRuntimePath, { escapeDollar: true });
  const shCmd = `PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH" exec node "${safePath}"`;
  const block = [
    '[mcp_servers.memory_cabinet]',
    'command = "/bin/sh"',
    `args = ["-c", "${shellDoubleQuote(shCmd)}"]`,
    'startup_timeout_sec = 30',
  ].join('\n');

  if (existing) {
    const bakPath = `${tomlPath}.bak.memory-cabinet`;
    if (!fs.existsSync(bakPath)) {
      fs.writeFileSync(bakPath, existing, { mode: 0o600 });
    }
  }

  const lines = existing ? existing.replace(/\r\n/g, '\n').split('\n') : [];
  const out = [];
  let inTargetSection = false;
  let replaced = false;

  for (const line of lines) {
    const sec = parseTomlHeader(line);
    if (sec !== null) {
      if (sec === 'mcp_servers.memory_cabinet') {
        if (!inTargetSection && !replaced) {
          out.push(...block.split('\n'));
          replaced = true;
        }
        inTargetSection = true;
        continue;
      }
      inTargetSection = false;
    }
    if (!inTargetSection) out.push(line);
  }

  if (!replaced) {
    if (out.length && out[out.length - 1].trim() !== '') out.push('');
    out.push(...block.split('\n'));
  }

  const finalToml = out.join('\n').trimEnd() + '\n';
  atomicWriteFile(tomlPath, finalToml);
  fs.chmodSync(tomlPath, 0o600);
  return {
    configPath: sanitizeDisplayPath(tomlPath),
    replaced,
  };
}

/**
 * Install Codex skill + MCP config into ~/.codex/.
 */
export function installCodexAdapter({ homeDir = os.homedir(), mcpRuntimePath } = {}) {
  const skillSrc = path.join(REPO_ROOT, 'adapters/codex/skills/memory-cabinet');
  const skillDest = path.join(homeDir, '.codex', 'skills', 'memory-cabinet');
  copyDirRecursive(skillSrc, skillDest, { clean: true });

  const tomlPath = path.join(homeDir, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(tomlPath), { recursive: true });
  const tomlRes = upsertCodexConfigToml(tomlPath, mcpRuntimePath ? { mcpRuntimePath } : {});
  return {
    skillDir: sanitizeDisplayPath(skillDest),
    ...tomlRes,
  };
}

function parseCliArgs(argv) {
  const flags = new Set();
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--init-vault' || a === '--install-runtime' || a === '--auto' || a === '--help') {
      flags.add(a.slice(2));
    } else if (a.startsWith('--target=')) {
      opts.target = a.slice('--target='.length);
    } else if (a.startsWith('--root=')) {
      opts.root = a.slice('--root='.length);
    } else if (a === '--target' && argv[i + 1]) {
      opts.target = argv[i + 1];
      i += 1;
    } else if (a === '--root' && argv[i + 1]) {
      opts.root = argv[i + 1];
      i += 1;
    }
  }
  return { flags, opts };
}

function detectInstalledClients(homeDir = os.homedir()) {
  const detected = [];
  if (fs.existsSync(path.join(homeDir, '.gemini'))) detected.push('antigravity');
  if (fs.existsSync(path.join(homeDir, '.codex'))) detected.push('codex');
  return detected;
}

async function main() {
  const { flags, opts } = parseCliArgs(process.argv.slice(2));
  if (flags.has('help') || (!flags.has('auto') && !flags.has('init-vault') && !flags.has('install-runtime') && !opts.target)) {
    console.log(`用法：node scripts/install.mjs --auto | [--init-vault] [--install-runtime] [--target antigravity,codex] [--root <vaultDir>]`);
    process.exit(0);
  }

  const vaultRoot = resolveVaultRoot({ root: opts.root });
  const runtimeDir = path.join(vaultRoot, 'runtime');
  const targets = opts.target
    ? opts.target.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    : flags.has('auto')
      ? detectInstalledClients()
      : [];
  const report = {};

  if (flags.has('auto') || flags.has('init-vault')) {
    report.vault = initVault(vaultRoot, { force: false });
  }
  if (flags.has('auto') || flags.has('install-runtime') || (targets.includes('codex') && !fs.existsSync(path.join(runtimeDir, 'mcp-server.mjs')))) {
    report.runtime = installRuntimeBundle(runtimeDir);
  }

  if (targets.includes('antigravity')) {
    report.antigravity = installAntigravityPlugin();
  }
  if (targets.includes('codex')) {
    const runtimeMcp = opts.root
      ? path.join(runtimeDir, 'mcp-server.mjs')
      : '$HOME/.memory-cabinet/runtime/mcp-server.mjs';
    report.codex = installCodexAdapter({ mcpRuntimePath: runtimeMcp });
  }

  console.log(JSON.stringify(report, null, 2));
}

const entryUrl = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (import.meta.url === entryUrl) {
  main().catch((err) => {
    console.error(err?.message || String(err));
    process.exit(1);
  });
}
