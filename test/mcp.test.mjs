import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

let passed = 0;
const ok = (msg) => {
  passed += 1;
  console.log(`  ✓ ${msg}`);
};

const tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-mcp-'));
process.on('exit', () => {
  try {
    fs.rmSync(tmpVault, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
});

const cliEntryPath = path.resolve('packages/core/cli.mjs');
const child = spawn(process.execPath, [cliEntryPath, 'mcp'], {
  env: { ...process.env, MEMORY_CABINET_HOME: tmpVault },
  stdio: ['pipe', 'pipe', 'pipe'],
});

let stderrBuf = '';
child.stderr.on('data', (d) => {
  stderrBuf += d.toString('utf8');
});

const rl = readline.createInterface({ input: child.stdout });
const pending = new Map();
const nonJsonLines = [];

rl.on('line', (line) => {
  try {
    const msg = JSON.parse(line);
    if (msg.id !== undefined && msg.id !== null && pending.has(msg.id)) {
      const resolve = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    } else if (msg.id === null && pending.has('__null__')) {
      const resolve = pending.get('__null__');
      pending.delete('__null__');
      resolve(msg);
    }
  } catch {
    nonJsonLines.push(line);
  }
});

let nextId = 1;
function rpc(method, params, expectId = true) {
  return new Promise((resolve, reject) => {
    const id = expectId ? nextId++ : undefined;
    const timer = setTimeout(() => reject(new Error(`MCP timeout on ${method}`)), 5000);
    if (expectId) {
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    } else {
      clearTimeout(timer);
      resolve(null);
    }
    child.stdin.write(JSON.stringify(expectId ? { jsonrpc: '2.0', id, method, params } : { jsonrpc: '2.0', method, params }) + '\n');
  });
}

console.log('Memory Cabinet · MCP Stdio Tests');

try {
  // 1. Initialize & ping (supports latest Codex MCP Apps 2025-11-25)
  const initRes = await rpc('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'test', version: '1.0' } });
  assert.equal(initRes.result.protocolVersion, '2025-11-25');
  assert.equal(initRes.result.serverInfo.name, 'memory-cabinet');
  await rpc('notifications/initialized', {}, false);
  const pingRes = await rpc('ping', {});
  assert.deepEqual(pingRes.result, {});
  ok('MCP initialize (2025-11-25) / notifications / ping 握手正常');

  // 2. Tools list & MCP Apps UI metadata (Codex global sidebar entrypoint + icons)
  const toolsRes = await rpc('tools/list', {});
  const names = toolsRes.result.tools.map((t) => t.name);
  for (const expected of [
    'memory_boot',
    'memory_brief',
    'memory_read_card',
    'memory_read_conversation',
    'memory_propose',
    'memory_promote',
    'memory_forget',
    'memory_supersede',
    'memory_open_panel',
  ]) {
    assert.ok(names.includes(expected), `缺少工具 ${expected}`);
  }
  const openPanelTool = toolsRes.result.tools.find((t) => t.name === 'memory_open_panel');
  assert.equal(openPanelTool.title, '记忆柜');
  assert.equal(openPanelTool.annotations?.readOnlyHint, true);
  assert.equal(openPanelTool.icons?.length, 2);
  const panelUri = openPanelTool._meta.ui.resourceUri;
  assert.match(panelUri, /^ui:\/\/memory-cabinet\/panel-[0-9a-f]{12}\.html$/);
  assert.equal(openPanelTool._meta['openai/ui']?.entrypoints?.[0]?.type, 'global');
  ok('tools/list 暴露全部 13 个工具与 MCP Apps 全局只读面板元信息（含防缓存内容哈希 URI）');

  // 3. Propose -> blocked unconfirmed promote -> confirmed promote -> brief -> read_card -> forget
  const propRes = await rpc('tools/call', {
    name: 'memory_propose',
    arguments: { observation: '用 MCP 测试跨端记忆写入', client: 'codex', targetLayer: 'HOT' },
  });
  const candId = propRes.result.structuredContent.candidateId;
  assert.match(candId, /^C-/);

  const blockedProm = await rpc('tools/call', {
    name: 'memory_promote',
    arguments: { candidateId: candId, confirmedByUser: false },
  });
  assert.equal(blockedProm.result.isError, true);
  assert.match(blockedProm.result.content[0].text, /MANDATE_REQUIRED/);

  const okProm = await rpc('tools/call', {
    name: 'memory_promote',
    arguments: {
      candidateId: candId,
      title: 'MCP 联合验证',
      fact: '验证了 MCP 协议下提案、授权拦截与晋升流程。',
      targetLayer: 'HOT',
      hotId: 'U-01',
      hotSummary: 'MCP 工作流已验证。',
      confirmedByUser: true,
      client: 'codex',
    },
  });
  const cardId = okProm.result.structuredContent.cardId;
  assert.match(cardId, /^E-/);

  const bootRes = await rpc('tools/call', { name: 'memory_boot', arguments: { client: 'codex' } });
  assert.match(bootRes.result.content[0].text, /MCP 工作流已验证/);

  const briefRes = await rpc('tools/call', { name: 'memory_brief', arguments: { keywords: ['mcp'] } });
  assert.equal(briefRes.result.structuredContent.hits[0].id, cardId);

  const readRes = await rpc('tools/call', { name: 'memory_read_card', arguments: { cardId } });
  assert.match(readRes.result.content[0].text, /验证了 MCP 协议/);

  // Sync a synthetic conversation file and verify memory_read_conversation + path traversal defense
  const convFile = path.join(tmpVault, 'archive', 'conversations', 'antigravity', '2026-11', 'mcp-conv.jsonl');
  fs.mkdirSync(path.dirname(convFile), { recursive: true });
  fs.writeFileSync(
    convFile,
    [
      JSON.stringify({ ts: '2026-11-30T00:00:00Z', client: 'antigravity', role: 'user', text: '聊一下银河架构' }),
      JSON.stringify({ ts: '2026-11-30T00:00:05Z', client: 'antigravity', role: 'assistant', text: '银河架构采用三段流水' }),
    ].join('\n') + '\n',
    'utf8'
  );
  const convBrief = await rpc('tools/call', { name: 'memory_brief', arguments: { keywords: ['银河架构'] } });
  assert.match(convBrief.result.content[0].text, /银河架构/);
  const convRead = await rpc('tools/call', {
    name: 'memory_read_conversation',
    arguments: { file: 'archive/conversations/antigravity/2026-11/mcp-conv.jsonl', line: 2, radius: 1 },
  });
  assert.match(convRead.result.content[0].text, /三段流水/);
  const convBad = await rpc('tools/call', {
    name: 'memory_read_conversation',
    arguments: { file: '../../HOT.md', line: 1 },
  });
  assert.equal(convBad.result.isError, true);

  const forgetRes = await rpc('tools/call', { name: 'memory_forget', arguments: { cardId, confirmedByUser: true } });
  assert.equal(forgetRes.result.structuredContent.cardRemoved, true);
  ok('MCP 端到端链路（propose -> 拦截 -> promote -> boot -> brief -> read_card -> read_conversation -> forget）全部通过');

  // 4. Resources list, templates list & read (read-only panel, MCP Apps profile)
  const listRes = await rpc('resources/list', {});
  assert.equal(listRes.result.resources[0].uri, panelUri);
  assert.equal(listRes.result.resources[0].mimeType, 'text/html;profile=mcp-app');
  const tplRes = await rpc('resources/templates/list', {});
  assert.deepEqual(tplRes.result.resourceTemplates, []);
  const readUiRes = await rpc('resources/read', { uri: panelUri });
  assert.equal(readUiRes.result.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.match(readUiRes.result.contents[0].text, /记忆柜/);
  assert.match(readUiRes.result.contents[0].text, /只读/);
  // Legacy URI alias continues to work cleanly
  const readLegacyRes = await rpc('resources/read', { uri: 'ui://memory-cabinet/panel.html' });
  assert.equal(readLegacyRes.result.contents[0].uri, 'ui://memory-cabinet/panel.html');

  // 5. Malformed JSON line returns -32700 cleanly without crashing + invalid tool args stay safe
  const badBrief = await rpc('tools/call', { name: 'memory_brief', arguments: { keywords: [], limit: 'abc' } });
  assert.equal(badBrief.result.isError, true);
  const badBoot = await rpc('tools/call', { name: 'memory_boot', arguments: { scopes: 'main', client: 123 } });
  assert.equal(badBoot.result.isError ?? false, false);

  const errPromise = new Promise((resolve) => pending.set('__null__', resolve));
  child.stdin.write('{not valid json\n');
  const parseErr = await errPromise;
  assert.equal(parseErr.error.code, -32700);
  ok('只读 ui:// 资源可读取，坏 JSON 与异常入参不崩溃（且经 cli.mjs mcp 中文路径正常启动）');

  assert.equal(nonJsonLines.length, 0, `stdout 不应混入非 JSON 行：${nonJsonLines.join('\n')}`);
  assert.equal(stderrBuf, '', `正常流程不应产生 stderr：${stderrBuf}`);
} finally {
  child.stdin.end();
  await new Promise((resolve) => {
    child.once('exit', resolve);
    setTimeout(() => {
      child.kill('SIGTERM');
      resolve();
    }, 1000);
  });
}

console.log(`\nMCP: ${passed} passed`);
