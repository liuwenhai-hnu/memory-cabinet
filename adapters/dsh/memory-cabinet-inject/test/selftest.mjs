// 插件自检：不安装、不连云，用假 ctx 跑真实 apply()。
// 覆盖：原 12 项契约 + 新增可见范围过滤 / NOW.md 近况过滤 / 空占位模板静默。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply, clip, filterHotByScope, handoffOnly, parseActiveNow } from '../index.js';

let passed = 0;
const ok = (label) => {
  passed += 1;
  console.log(`  ✓ ${label}`);
};

const temps = [];
function tmpRoot(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mc-${name}-`));
  temps.push(dir);
  return dir;
}
process.on('exit', () => {
  for (const dir of temps) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

function fakeCtx() {
  const state = { sections: [], effects: [], warnings: [] };
  return {
    state,
    logger: { warn: (msg) => state.warnings.push(msg) },
    systemPrompt: {
      section(section) {
        state.sections.push(section);
        return () => {};
      },
    },
    effect(factory) {
      state.effects.push(factory());
      return () => {};
    },
  };
}

function boot(config) {
  const ctx = fakeCtx();
  apply(ctx, config);
  const section = ctx.state.sections[0];
  assert.ok(section, '应当注册了一个 section');
  return {
    ctx,
    section,
    run: (cwd) => section.text({ agent: { session: { header: { cwd } } } }),
    runRaw: (args) => section.text(args),
  };
}

function writeMemory(root, files) {
  fs.mkdirSync(path.join(root, 'memory'), { recursive: true });
  for (const [file, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, 'memory', file), body, 'utf8');
  }
}

function snapshot(root) {
  const out = {};
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.name.startsWith('inject-log')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, rel);
      else out[rel] = fs.readFileSync(full, 'utf8');
    }
  };
  if (fs.existsSync(root)) walk(root, '');
  return out;
}

const logFile = (root) => path.join(root, 'memory', 'inject-log.jsonl');
const readLog = (root) =>
  fs.existsSync(logFile(root))
    ? fs.readFileSync(logFile(root), 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
    : [];

const HOT = ['# 便签', '', '### U-01｜all', '示例用户偏好简短回答。', '', '### U-02｜all', '示例用户每周日复盘。', '', '### M-01｜main', '仅主对话可见规则。', ''].join('\n');
const HANDOFF = [
  '# 交接卡',
  '',
  '## 下一步（谁拍板）',
  '- 等用户：确认下一步',
  '',
  '## 卡外说明',
  '- 卡片之后的进展以用户口述为准',
  '',
  '## 这一段不该进上下文',
  '这里是长篇背景，不该被注入。',
  '',
].join('\n');

console.log('DSH memory-cabinet-inject · 自检');

// 1-12 原版回归用例
{
  const { run, runRaw } = boot();
  assert.equal(run(null), '');
  assert.equal(runRaw(undefined), '');
  assert.equal(runRaw({}), '');
  ok('会话没有工作区、或运行时不给会话目录时不注入');
}
{
  const root = tmpRoot('nomem');
  const { run } = boot();
  assert.equal(run(root), '');
  assert.equal(fs.existsSync(path.join(root, 'memory')), false);
  ok('没有 memory/ 时什么都不做，也不创建目录');
}
{
  const root = tmpRoot('noHOT');
  writeMemory(root, { 'notes.md': '# 别人的笔记\n' });
  const { run } = boot();
  assert.equal(run(root), '');
  assert.equal(fs.existsSync(logFile(root)), false);
  ok('有 memory/ 但没便签时不注入，也不新建 inject-log.jsonl');
}
{
  const root = tmpRoot('normal');
  writeMemory(root, { 'HOT.md': HOT, 'S0_HANDOFF.md': HANDOFF });
  const { run } = boot();
  const body = run(root);
  assert.match(body, /【记忆柜·便签】/);
  assert.match(body, /示例用户每周日复盘/);
  assert.match(body, /## 下一步（谁拍板）/);
  assert.match(body, /## 卡外说明/);
  assert.doesNotMatch(body, /这一段不该进上下文/);
  ok('注入便签，交接卡只带「下一步」「卡外说明」两节');
}
{
  const root = tmpRoot('clip');
  writeMemory(root, { 'HOT.md': '# 便签\n' + '长'.repeat(120) + '\n', 'S0_HANDOFF.md': HANDOFF });
  const { run } = boot({ maxHotChars: 50 });
  const body = run(root);
  assert.match(body, /已截断/);
  const hotBlock = body.split('【记忆柜·交接】')[0].replace('【记忆柜·便签】\n', '').trim();
  assert.ok(Array.from(hotBlock).length <= 50, `截断后应当不超上限，实际 ${Array.from(hotBlock).length}`);
  ok('超长便签按上限截断，后缀算在预算里');
}
{
  const root = tmpRoot('emoji');
  writeMemory(root, { 'HOT.md': '# 便签\n' + '😀'.repeat(30) + '\n', 'S0_HANDOFF.md': HANDOFF });
  const { run } = boot({ maxHotChars: 30 });
  const body = run(root);
  assert.equal(Buffer.from(body, 'utf8').toString('utf8'), body);
  ok('按码点截断，不会切出半个 emoji');
}
{
  const root = tmpRoot('log');
  writeMemory(root, { 'HOT.md': HOT, 'S0_HANDOFF.md': HANDOFF });
  const { run } = boot();
  const first = run(root);
  run(root);
  run(root);
  const rows = readLog(root);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].event, 'inject');
  assert.equal(rows[0].bytes, Buffer.byteLength(first, 'utf8'));
  ok('每次真注入写一行日志，字节数可复算');
}
{
  const root = tmpRoot('readonly');
  writeMemory(root, { 'HOT.md': HOT, 'S0_HANDOFF.md': HANDOFF, 'EVENTS.md': '# 事件卡\n' });
  const before = snapshot(root);
  const { run } = boot();
  run(root);
  run(root);
  assert.deepEqual(snapshot(root), before);
  ok('注入是只读的：除日志外的数据文件逐字节不变');
}
{
  const root = tmpRoot('scope');
  const other = tmpRoot('outside');
  writeMemory(root, { 'HOT.md': HOT, 'S0_HANDOFF.md': HANDOFF });
  const { run } = boot({ root });
  assert.equal(run(other), '');
  assert.deepEqual(fs.readdirSync(other), []);
  assert.match(run(path.join(root, 'sub')), /【记忆柜·便签】/);
  ok('固定工作区后，越界会话不注入、外部目录零写入；子目录仍注入');
}
{
  const root = tmpRoot('nolog');
  writeMemory(root, { 'HOT.md': HOT, 'S0_HANDOFF.md': HANDOFF });
  const { run } = boot({ log: false });
  run(root);
  assert.equal(fs.existsSync(logFile(root)), false);
  ok('log: false 时完全静默');
}
{
  const root = tmpRoot('badcfg');
  writeMemory(root, { 'HOT.md': HOT, 'S0_HANDOFF.md': HANDOFF });
  const { run, section, ctx } = boot({ root: 123, maxHotChars: 'abc', order: 'abc', handoffSections: '下一步', scopes: 123, log: 'yes' });
  assert.equal(section.order, 40);
  const body = run(root);
  assert.match(body, /示例用户每周日复盘/);
  assert.ok(ctx.state.warnings.length >= 5);
  ok('坏配置逐项告警并回落默认，不影响注入');
}
{
  assert.match(handoffOnly('##下一步\n- a\n## 别的\n- b', ['下一步']), /- a/);
  assert.doesNotMatch(handoffOnly('## 下一步骤\n- a', ['下一步']), /- a/);
  assert.equal(clip('', 10), '');
  ok('交接小节边界正常');
}

// 13-15 新增 v1.0 回归：scope 过滤、NOW.md 过滤、空模板静默
{
  const root = tmpRoot('scopes-v1');
  writeMemory(root, {
    'HOT.md': HOT,
    'NOW.md': '# 近况\n\n### N-01｜review_by: 2099-12-31\n有效近况\n\n### N-02｜review_by: 2020-01-01\n过期近况\n',
  });
  const { run } = boot({ scopes: ['all', 'critical'] });
  const body = run(root);
  assert.match(body, /示例用户偏好简短回答/);
  assert.doesNotMatch(body, /仅主对话可见规则/);
  assert.match(body, /有效近况/);
  assert.doesNotMatch(body, /过期近况/);
  assert.match(filterHotByScope(HOT, ['all']), /U-01/);
  assert.doesNotMatch(parseActiveNow(fs.readFileSync(path.join(root, 'memory', 'NOW.md'), 'utf8')), /过期近况/);
  ok('scopes 真正过滤 main 便签，且 NOW.md 自动过滤过期近况');
}
{
  const root = tmpRoot('empty-tmpl');
  writeMemory(root, {
    'HOT.md': '# 便签\n\n### U-01｜all\n<!-- 空注释模板 -->\n',
    'NOW.md': '# 近况\n\n### N-01｜review_by: 2099-12-31\n<!-- 占位 -->\n',
  });
  const { run } = boot();
  assert.equal(run(root), '');
  assert.equal(fs.existsSync(logFile(root)), false);
  ok('空模板注释不注入且不新建日志');
}

console.log(`\nDSH Inject: ${passed} 项全部通过`);
