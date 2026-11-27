// 宿主半边自检：不装插件、不连前端，用假 ctx 跑真实 apply()。
// 覆盖：原 9 项契约 + 5 处 Bug 回归（emoji 码点截断 / 2+ 位卡号 / 最新在前 / 驳回拒绝过滤 / 配置校验 & NOW.md）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply, buildOverview, clip, countEntries, parseCandidates, parseCards, parseLog } from '../index.js';

let passed = 0;
const ok = (label) => {
  passed += 1;
  console.log(`  ✓ ${label}`);
};

const temps = [];
function tmpRoot(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mcp-${name}-`));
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

const EVENTS = [
  '# 事件卡',
  '',
  '## E-2026-01-01-01｜示例：把旧照片按年份归档',
  '- 时间：2026-01-01',
  '- 事实：示例人物决定按年份分三个目录。',
  '',
  '## E-2026-01-02-01 另一个写法（没竖线）',
  '- 事实：标题里没有竖线也能解析。',
  '',
  '## E-2026-01-02-100｜第 100 号卡片',
  '- 事实：测试三位序号卡片且最新在前。',
  '',
  '## 格式约定',
  '- 这一节不是卡，不该出现。',
  '',
].join('\n');

const CANDIDATES = [
  '| 编号 | 日期 | 观察到什么 | 来源 | 建议 | 状态 |',
  '|---|---|---|---|---|---|',
  '| K-01 | 2026-01-01 | 示例：想每周复盘一次 | 对话 | 进事件卡 | 待确认 |',
  '| K-02 | 2026-01-02 | 示例：已经确认的偏好 | 对话 | 进便签 | 已晋升 |',
  '| C-2026-01-03-01 | 2026-01-03 | 示例：已经拒绝的观察 | 对话 | 忽略 | 拒绝 |',
  '| C-2026-01-03-02 | 2026-01-03 | 示例：作废的观察 | 对话 | 忽略 | 作废 |',
  '',
].join('\n');

const LOG = [
  '{"ts":"2026-01-01T10:00:00.000Z","event":"inject","bytes":120}',
  '坏行',
  '{"ts":"2026-01-01T10:01:00.000Z","event":"inject","bytes":130}',
  '',
].join('\n');

const HOT = ['# 便签', '', '### U-01｜all', '示例一行。', '', '### M-01｜main', '示例两行。', ''].join('\n');

console.log('DSH memory-cabinet-panel · 自检');

// 1. 事件卡：支持 2+ 位序号 + 最新在前 + 非卡小节过滤
{
  const cards = parseCards(EVENTS);
  assert.equal(cards.length, 3);
  assert.equal(cards[0].id, 'E-2026-01-02-100', '最新卡片应排最前，且支持两位以上序号');
  assert.equal(cards[1].id, 'E-2026-01-02-01');
  assert.equal(cards[2].id, 'E-2026-01-01-01');
  assert.doesNotMatch(JSON.stringify(cards), /不是卡/);
  ok('事件卡解析支持两位以上序号并按最新在前排序');
}

// 2. Emoji 码点安全截断
{
  const clipped = clip('😀'.repeat(15), 10);
  assert.equal(Buffer.from(clipped, 'utf8').toString('utf8'), clipped);
  assert.equal(Array.from(clipped).length, 11); // 10 chars + '…'
  ok('事件卡正文按码点安全截断，不会切出半个 emoji');
}

// 3. 候选：支持 K-xx / C-xx 且拒绝/作废/已晋升均排除出待裁决
{
  const rows = parseCandidates(CANDIDATES);
  assert.equal(rows.length, 4);
  ok('候选表格解析出 K-xx 与 C-xx 编号');
}

// 4. 日志
{
  const rows = parseLog(LOG, 10);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].ts, '2026-01-01T10:01:00.000Z');
  ok('注入日志跳过坏行，新的排前面');
}

// 5. 便签条目数
{
  assert.equal(countEntries(HOT), 2);
  assert.equal(countEntries(''), 0);
  ok('便签条目按 `### 编号` 数');
}

// 6. 整包数据 + 拒绝/作废过滤 + NOW.md
{
  const root = tmpRoot('overview');
  fs.mkdirSync(path.join(root, 'memory'), { recursive: true });
  fs.writeFileSync(path.join(root, 'memory', 'HOT.md'), HOT);
  fs.writeFileSync(path.join(root, 'memory', 'NOW.md'), '### N-01｜review_by: 2099-12-31\n进行中\n');
  fs.writeFileSync(path.join(root, 'memory', 'EVENTS.md'), EVENTS);
  fs.writeFileSync(path.join(root, 'memory', 'CANDIDATES.md'), CANDIDATES);
  fs.writeFileSync(path.join(root, 'memory', 'inject-log.jsonl'), LOG);
  const data = buildOverview(root, { maxCards: 2 });
  assert.equal(data.exists, true);
  assert.equal(data.hot.entries, 2);
  assert.equal(data.now.active, 1);
  assert.equal(data.cards.length, 2);
  assert.equal(data.cards[0].id, 'E-2026-01-02-100', 'maxCards 截断前应保留最新卡片');
  assert.equal(data.pending.length, 1, '已晋升/拒绝/作废均不应算待裁决');
  assert.equal(data.pending[0].id, 'K-01');
  assert.equal(data.lastInject.bytes, 130);
  ok('overview 最新卡片优先截断、排除拒绝/作废候选，并含 NOW.md');
}

// 7. 没有 memory/ 也不崩
{
  const root = tmpRoot('empty');
  const data = buildOverview(root);
  assert.equal(data.exists, false);
  assert.equal(data.hot.entries, 0);
  assert.deepEqual(data.cards, []);
  assert.equal(data.lastInject, null);
  ok('工作区里没有 memory/ 时返回空快照，不抛错');
}

// 8. 路由 + 坏配置校验告警
{
  const root = tmpRoot('route');
  fs.mkdirSync(path.join(root, 'memory'), { recursive: true });
  fs.writeFileSync(path.join(root, 'memory', 'HOT.md'), HOT);
  let handler = null;
  const warnings = [];
  const ctx = {
    connection: { register: (_ctx, route, fn) => { handler = { route, fn }; return () => {}; } },
    workingDirectory: { defaultDirectory: root },
    logger: { warn: (m) => warnings.push(m) },
  };
  apply(ctx, { routePath: 'invalid', maxCards: 'bad', maxCardChars: -1, maxLogRows: 0 });
  assert.equal(handler.route, '/memory-cabinet-panel');
  assert.ok(warnings.length >= 4);

  const overview = await handler.fn('overview');
  assert.equal(overview.ok, true);
  assert.equal(overview.value.hot.entries, 2);

  const unknown = await handler.fn('不存在的操作');
  assert.equal(unknown.ok, false);
  ok('路由注册与坏配置回落告警正常');
}

console.log(`\nDSH Panel: ${passed} 项全部通过`);
