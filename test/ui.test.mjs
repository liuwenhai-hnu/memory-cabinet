import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { directRecord, initVault } from '../packages/core/src/index.mjs';
import { renderCabinetHtml } from '../packages/ui/render.mjs';
import { startUiServer } from '../packages/ui/server.mjs';

let passed = 0;
const ok = (msg) => {
  passed += 1;
  console.log(`  ✓ ${msg}`);
};

function snapshotDir(dir) {
  const out = {};
  const walk = (cur, rel) => {
    for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, e.name);
      const key = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(full, key);
      else out[key] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(dir, '');
  return out;
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-ui-'));
process.on('exit', () => {
  try {
    fs.rmSync(root, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
});

initVault(root);
directRecord(root, {
  title: 'UI 测试卡片',
  fact: '确认只读 UI 能展示事件卡且不修改任何文件。',
  tags: ['UI', '只读'],
  targetLayer: 'HOT',
  hotId: 'U-01',
  hotSummary: 'UI 只读测试便签',
  explicitUserRequest: true,
});

const beforeSnap = snapshotDir(root);
const srv = await startUiServer({ root, port: 0 });

console.log('Memory Cabinet · Read-Only UI Server Tests');
try {
  // 1. /healthz
  const h = await fetch(`${srv.url}/healthz`);
  assert.equal(h.status, 200);
  const hJson = await h.json();
  assert.equal(hJson.ok, true);
  assert.equal(hJson.mode, 'read-only');
  ok('/healthz 返回只读健康状态');

  // 2. GET / & GET /api/overview
  const htmlResp = await fetch(`${srv.url}/`);
  assert.equal(htmlResp.status, 200);
  const html = await htmlResp.text();
  assert.match(html, /记忆柜/);
  assert.match(html, /UI 测试卡片/);

  const ovResp = await fetch(`${srv.url}/api/overview`);
  assert.equal(ovResp.status, 200);
  const ov = await ovResp.json();
  assert.equal(ov.mode, 'read-only');
  assert.equal(ov.totalCards, 1);
  assert.equal(ov.hot.entries, 1);

  const qResp = await fetch(`${srv.url}/api/overview?q=${encodeURIComponent('不存在关键词')}`);
  const qOv = await qResp.json();
  assert.equal(qOv.cards.length, 0);
  ok('HTML 与 /api/overview 接口及搜索过滤正常');

  // 3. Reject write HTTP methods with 405 & malformed URL target with 400
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const r = await fetch(`${srv.url}/api/overview`, { method, body: '{}' });
    assert.equal(r.status, 405, `${method} 应当返回 405`);
  }
  const rawBadStatus = await new Promise((resolve, reject) => {
    const sock = net.connect(srv.port, '127.0.0.1', () => {
      sock.write('GET http://[invalid HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
    });
    let buf = '';
    sock.on('data', (c) => { buf += c.toString('utf8'); });
    sock.on('end', () => resolve(buf.split('\r\n')[0]));
    sock.on('error', reject);
  });
  assert.match(rawBadStatus, /400/);
  ok('POST / PUT / DELETE / PATCH 返回 405，畸形 URL 返回 400 不崩溃');

  // 4. Byte-for-byte immutability check
  assert.deepEqual(snapshotDir(root), beforeSnap);
  ok('访问前后整个记忆柜目录逐字节不变');

  // 5. Embedded MCP Apps handshake (module script, retry tolerance, theme sync, ping & live refresh)
  const embeddedHtml = renderCabinetHtml({ initialOverview: ov, embedded: true });
  assert.match(embeddedHtml, /<script type="module">/);
  const scriptMatch = /<script type="module">([\s\S]*?)<\/script>/.exec(embeddedHtml);
  assert.ok(scriptMatch, '嵌入 HTML 必须包含 <script type="module"> 内联脚本');
  const sentToHost = [];
  const listeners = new Map();
  let currentTheme = 'light';
  const makeNode = () => ({
    attrs: {},
    children: [],
    className: '',
    textContent: '',
    innerHTML: '',
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    addEventListener() {},
    appendChild(c) { this.children.push(c); },
  });
  const appRoot = makeNode();
  const docEl = {
    setAttribute(k, v) { if (k === 'data-theme') currentTheme = v; },
    getAttribute(k) { return k === 'data-theme' ? currentTheme : null; },
  };
  const fakeWindow = {
    matchMedia: () => ({ matches: false }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    parent: {
      postMessage(msg) {
        sentToHost.push(msg);
      },
    },
  };
  const ctx = vm.createContext({
    window: fakeWindow,
    document: {
      documentElement: docEl,
      getElementById: (id) => (id === 'app' ? appRoot : null),
      createElement: () => makeNode(),
      createTextNode: (t) => ({ textContent: t }),
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Map,
    Set,
    Promise,
    Error,
    Object,
    Array,
    String,
    JSON,
    encodeURIComponent,
  });
  vm.runInContext(scriptMatch[1], ctx);

  // App must immediately send ui/initialize on mount (id: 0)
  assert.equal(sentToHost.length, 1);
  assert.equal(sentToHost[0].method, 'ui/initialize');
  assert.equal(sentToHost[0].params.protocolVersion, '2026-01-26');
  // Simulate first packet dropped by sandbox proxy -> must retry within ~600ms
  await new Promise((r) => setTimeout(r, 560));
  assert.ok(sentToHost.filter((m) => m.method === 'ui/initialize').length >= 2, '首包丢包后应自动重试 ui/initialize');
  const retryInit = sentToHost.filter((m) => m.method === 'ui/initialize').at(-1);

  // Simulate Codex host replying to retry with dark theme
  const dispatch = (data) => {
    for (const fn of listeners.get('message') || []) fn({ data });
  };
  dispatch({
    jsonrpc: '2.0',
    id: retryInit.id,
    result: {
      protocolVersion: '2026-01-26',
      hostInfo: { name: 'codex-desktop', version: '1.0' },
      hostCapabilities: {},
      hostContext: { theme: 'dark' },
    },
  });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(currentTheme, 'dark', '应自动同步宿主深色主题');
  assert.equal(
    sentToHost.filter((m) => m.method === 'ui/notifications/initialized').length,
    1,
    '收到 ui/initialize 响应后必须且仅发送一次 ui/notifications/initialized'
  );
  assert.ok(
    sentToHost.some((m) => m.method === 'tools/call' && m.params?.name === 'memory_open_panel'),
    '握手完成后应能通过 tools/call 拉取最新记忆柜快照'
  );

  // Simulate host ping -> must reply with matching id and empty result
  dispatch({ jsonrpc: '2.0', id: 99, method: 'ping', params: {} });
  assert.ok(
    sentToHost.some((m) => m.id === 99 && m.result && typeof m.result === 'object'),
    '必须正确应答宿主 ping 请求'
  );
  // Resolve pending silent refresh timer cleanly so process exits immediately
  const refreshCall = sentToHost.find((m) => m.method === 'tools/call');
  if (refreshCall) {
    dispatch({ jsonrpc: '2.0', id: refreshCall.id, result: { structuredContent: ov } });
  }
  ok('嵌入版 MCP Apps 握手（含丢包重试 -> ui/notifications/initialized）、主题同步、ping 与实时刷新全部通过');
} finally {
  await srv.close();
}

console.log(`\nUI: ${passed} passed`);
