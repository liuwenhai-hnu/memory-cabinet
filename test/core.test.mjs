import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  archiveExpiredNow,
  auditVault,
  buildInjectPayload,
  buildOverview,
  directRecord,
  filterHotByScope,
  forgetMemory,
  initVault,
  migrateFromDsh,
  parseCandidates,
  parseEvents,
  parseHot,
  parseNow,
  promoteCandidate,
  proposeCandidate,
  readConversationLines,
  readSafe,
  rejectCandidate,
  searchVault,
  setAutonomyTier,
  supersedeCard,
  syncAllChats,
  syncAntigravityTranscript,
  withVaultLock,
} from '../packages/core/src/index.mjs';
import { upsertCodexConfigToml } from '../scripts/install.mjs';

let passed = 0;
const ok = (msg) => {
  passed += 1;
  console.log(`  ✓ ${msg}`);
};

const temps = [];
function tmpDir(label) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `mc-core-${label}-`));
  temps.push(d);
  return d;
}
process.on('exit', () => {
  for (const d of temps) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

console.log('Memory Cabinet · Core Tests');

// 1. Init creates clean room; empty templates inject NOTHING and write ZERO inject-log
{
  const root = path.join(tmpDir('init'), 'vault');
  const res = initVault(root);
  assert.ok(res.created.includes('HOT.md'));
  assert.ok(res.created.includes('NOW.md'));
  assert.ok(res.created.includes('EVENTS.md'));
  assert.ok(res.created.includes('CANDIDATES.md'));
  assert.ok(res.created.includes('config.json'));
  assert.ok(res.created.includes('README.md'));
  assert.equal(searchVault(root, { keywords: ['记忆柜'], deep: true }).length, 0);

  const audit = auditVault(root);
  assert.equal(audit.ok, true);
  assert.equal(audit.stats.hotEntries, 0);

  const inj = buildInjectPayload({ vaultRoot: root, log: true, client: 'test' });
  assert.equal(inj.hasContent, false);
  assert.equal(inj.body, '');
  assert.equal(fs.existsSync(path.join(root, 'logs', 'inject-log.jsonl')), false);
  ok('初始化空房间后，模板注释不注入、不写 inject-log，巡检通过');
}

// 2. Propose + Tier 1 autonomy gate + Promote to HOT & EVENTS + Reject
{
  const root = tmpDir('promote');
  initVault(root);

  const prop = proposeCandidate(root, {
    observation: '回复时尽量少用管理学黑话|先说大白话',
    source: '对话约定',
    client: 'antigravity',
    targetLayer: 'HOT',
    advice: '晋升到 U-02',
  });
  assert.match(prop.candidateId, /^C-\d{4}-\d{2}-\d{2}-01$/);

  // Pipe inside cell must be escaped so Markdown table remains valid
  const parsedCand = parseCandidates(readSafe(path.join(root, 'CANDIDATES.md')));
  assert.equal(parsedCand.length, 1);
  assert.ok(parsedCand[0].observation.includes('｜'));

  // Tier 1 conservative must block unconfirmed promote
  assert.throws(
    () =>
      promoteCandidate(root, {
        candidateId: prop.candidateId,
        confirmedByUser: false,
      }),
    /MANDATE_REQUIRED/
  );

  // Confirmed promote writes EVENTS + updates HOT U-02 + marks candidate promoted
  const prom = promoteCandidate(root, {
    candidateId: prop.candidateId,
    title: '交流偏好：大白话先说结论',
    fact: '用户偏好先给结论再用大白话解释，避免堆砌管理学黑话。',
    tags: ['沟通', '偏好'],
    targetLayer: 'HOT',
    hotId: 'U-02',
    scope: 'all',
    hotSummary: '先讲大白话和结论，少堆管理学黑话。',
    confirmedByUser: true,
    client: 'antigravity',
  });
  assert.match(prom.cardId, /^E-\d{4}-\d{2}-\d{2}-01$/);
  assert.equal(prom.hotId, 'U-02');
  assert.equal(prom.audit.ok, true);

  const hotParsed = parseHot(readSafe(path.join(root, 'HOT.md')));
  const u02 = hotParsed.entries.find((e) => e.id === 'U-02');
  assert.equal(u02.isPlaceholder, false);
  assert.deepEqual(u02.refs, [prom.cardId]);

  // Reject path
  const p2 = proposeCandidate(root, { observation: '今天天气不错', client: 'codex' });
  const rej = rejectCandidate(root, { candidateId: p2.candidateId, reason: '一次性闲聊' });
  assert.match(rej.status, /已驳回/);
  const candsAfter = parseCandidates(readSafe(path.join(root, 'CANDIDATES.md')));
  assert.equal(candsAfter.filter((r) => r.isPending).length, 0);
  ok('Tier 1 保守档拦截未确认晋升；确认后原子写入 EVENTS+HOT 并更新候选；驳回正确排除待裁决');
}

// 3. Autonomy tiers: semi-auto allows EVENTS/NOW, blocks HOT; auto allows HOT
{
  const root = tmpDir('tiers');
  initVault(root);
  assert.throws(
    () => directRecord(root, { fact: '未授权写', explicitUserRequest: false }),
    /MANDATE_REQUIRED/
  );

  setAutonomyTier(root, 'semi-auto');
  const r1 = directRecord(root, {
    title: '半自动事件',
    fact: '用户喜欢直接给验证结果。',
    targetLayer: 'EVENTS',
    explicitUserRequest: false,
  });
  assert.match(r1.cardId, /^E-/);
  assert.throws(
    () =>
      directRecord(root, {
        fact: '想偷改便签',
        targetLayer: 'HOT',
        hotSummary: '不应通过',
        explicitUserRequest: false,
      }),
    /MANDATE_REQUIRED/
  );

  setAutonomyTier(root, 'auto');
  const r2 = directRecord(root, {
    fact: '全自动写入便签测试',
    targetLayer: 'HOT',
    hotId: 'U-03',
    hotSummary: '全自动便签内容',
    explicitUserRequest: false,
  });
  assert.equal(r2.hotId, 'U-03');
  ok('三档自主权旋钮按策略严格拦截与放行');
}

// 4. Scope filtering & NOW.md expiry filtering & archiveExpiredNow
{
  const root = tmpDir('scopes-now');
  initVault(root);
  directRecord(root, {
    title: '公开偏好',
    fact: '用简体中文回答。',
    targetLayer: 'HOT',
    hotId: 'U-01',
    scope: 'all',
    hotSummary: '全程简体中文。',
    explicitUserRequest: true,
  });
  directRecord(root, {
    title: '主对话私有提醒',
    fact: '仅主对话可见的个人规划。',
    targetLayer: 'HOT',
    hotId: 'M-02',
    scope: 'main',
    hotSummary: '私人工作计划，不给外部 QQ 群看。',
    explicitUserRequest: true,
  });

  // Add one active NOW entry and one expired NOW entry
  directRecord(root, {
    title: '当前备考',
    fact: '正在备考期末。',
    targetLayer: 'NOW',
    nowId: 'N-01',
    reviewBy: '2099-12-31',
    nowSummary: '这两周重点备考，问答从简。',
    explicitUserRequest: true,
  });
  directRecord(root, {
    title: '已过期近况',
    fact: '上个月的一次出差。',
    targetLayer: 'NOW',
    nowId: 'N-02',
    reviewBy: '2020-01-01',
    nowSummary: '上个月去出差，已过期。',
    explicitUserRequest: true,
  });

  const externalInj = buildInjectPayload({
    vaultRoot: root,
    scopes: ['all', 'critical'],
    log: false,
    client: 'qq',
  });
  assert.match(externalInj.body, /全程简体中文/);
  assert.doesNotMatch(externalInj.body, /私人工作计划/);
  assert.match(externalInj.body, /重点备考/);
  assert.doesNotMatch(externalInj.body, /已过期/);

  const mainInj = buildInjectPayload({
    vaultRoot: root,
    scopes: ['all', 'main', 'critical'],
    log: false,
    client: 'antigravity',
  });
  assert.match(mainInj.body, /私人工作计划/);
  assert.match(mainInj.body, /1 条近况已到期/);

  const arch = archiveExpiredNow(root, { nowId: 'N-02', promoteToEvent: true, note: '已完成归档' });
  assert.equal(arch.archived, true);
  assert.match(arch.cardId, /^E-/);
  const nowAfter = parseNow(readSafe(path.join(root, 'NOW.md')));
  assert.equal(nowAfter.expiredEntries.length, 0);
  ok('可见范围过滤隔离 main 便签；过期 NOW.md 不注入且可归档沉淀');
}

// 5. Supersede & Forget cascading cleanup
{
  const root = tmpDir('lifecycle');
  initVault(root);
  const rec = directRecord(root, {
    title: '默认用 GPT',
    fact: '2026 年 3 月主力用 ChatGPT。',
    targetLayer: 'HOT',
    hotId: 'U-01',
    scope: 'all',
    hotSummary: '主力用 GPT。',
    explicitUserRequest: true,
  });

  const sup = supersedeCard(root, {
    oldCardId: rec.cardId,
    title: '改用 Gemini 4',
    fact: '2026 年 11 月切回 Gemini。',
    hotSummary: '主力已切回 Gemini。',
    confirmedByUser: true,
  });
  assert.notEqual(sup.newCardId, rec.cardId);
  assert.deepEqual(sup.updatedHotIds, ['U-01']);

  const cards = parseEvents(readSafe(path.join(root, 'EVENTS.md')));
  const oldCard = cards.find((c) => c.id === rec.cardId);
  assert.match(oldCard.status, new RegExp(`已被 ${sup.newCardId} 替代`));

  // By default search excludes superseded old cards unless includeSuperseded=true
  const searchDefault = searchVault(root, { keywords: ['ChatGPT'] });
  assert.equal(searchDefault.length, 0);
  const searchHist = searchVault(root, { keywords: ['ChatGPT'], includeSuperseded: true });
  assert.equal(searchHist[0].id, rec.cardId);

  // Forget cascades to delete HOT.md U-01 referencing newCardId
  const fgt = forgetMemory(root, { cardId: sup.newCardId, confirmedByUser: true });
  assert.equal(fgt.cardRemoved, true);
  assert.deepEqual(fgt.removedHotIds, ['U-01']);
  assert.equal(filterHotByScope(readSafe(path.join(root, 'HOT.md'))), '');
  assert.equal(auditVault(root).ok, true);
  ok('supersede 保留旧卡轨迹并更新便签；forget 删卡同步清便签不留悬空引用');
}

// 6. CJK + case-insensitive English search ranking & Audit catches stale candidates & dangling refs
{
  const root = tmpDir('search-audit');
  initVault(root);
  directRecord(root, {
    title: 'Antigravity 和 Codex 记忆协同',
    fact: '使用 MCP 协议让 Gemini 与 Codex 共享本地 Markdown。',
    tags: ['MCP', '跨端'],
    targetLayer: 'EVENTS',
    explicitUserRequest: true,
  });
  const hits = searchVault(root, { keywords: ['gemini', '共享'] });
  assert.ok(hits.length >= 1);
  assert.match(hits[0].id, /^E-/);

  // Inject a stale candidate (10 days old) and a dangling HOT ref
  const candPath = path.join(root, 'CANDIDATES.md');
  fs.appendFileSync(
    candPath,
    '| C-2026-01-01-01 | 2026-01-01 | 很久以前的未裁决候选 | 测试 | EVENTS | 待看 | 待确认 |\n',
    'utf8'
  );
  const hotPath = path.join(root, 'HOT.md');
  fs.appendFileSync(hotPath, '\n### U-99｜all｜refs: E-1999-01-01-99\n悬空测试\n', 'utf8');

  const audit = auditVault(root, { nowDate: new Date('2026-11-26T00:00:00Z') });
  assert.equal(audit.ok, false);
  assert.equal(audit.danglingRefs.length, 1);
  assert.equal(audit.staleCandidates.length, 1);
  ok('卡片检索支持大小写不敏感中英混合匹配；巡检精确捕获悬空引用与超 7 天候选');
}

// 7. Legacy DSH layout compatibility + migrateFromDsh + stale lock recovery
{
  const oldWs = tmpDir('old-dsh');
  const oldMem = path.join(oldWs, 'memory');
  fs.mkdirSync(path.join(oldMem, 'archive'), { recursive: true });
  fs.writeFileSync(path.join(oldMem, 'HOT.md'), '# 便签\n\n### U-01｜all\n旧 DSH 真实偏好。\n', 'utf8');
  fs.writeFileSync(path.join(oldMem, 'EVENTS.md'), '# 事件卡\n\n## E-2026-05-01-01｜旧记忆\n- 时间：2026-05-01 09:00\n- 出处：DSH\n- 事实：从旧版本保留下来的事实。\n- 结论指针：U-01\n', 'utf8');
  fs.writeFileSync(path.join(oldMem, 'archive', 'notes.md'), '归档深度检索关键词：量子光学\n', 'utf8');

  // Direct reading of legacy <ws>/memory/ works via buildOverview & searchVault --deep
  const ovOld = buildOverview(oldWs);
  assert.equal(ovOld.cards.length, 1);
  assert.equal(searchVault(oldWs, { keywords: ['量子光学'], deep: true }).length, 1);

  // Migrate into fresh global vault
  const newVault = tmpDir('new-vault');
  initVault(newVault);
  const mig = migrateFromDsh(newVault, { fromDir: oldWs });
  assert.ok(mig.copied.includes('HOT.md'));
  assert.ok(mig.copied.includes('EVENTS.md'));
  assert.ok(mig.copiedArchive.includes('notes.md'));
  assert.match(readSafe(path.join(newVault, 'HOT.md')), /旧 DSH 真实偏好/);

  // Re-migrating without --force refuses because destination now has real content
  assert.throws(() => migrateFromDsh(newVault, { fromDir: oldWs }), /已包含真实数据/);
  // With --force creates .bak backup
  const migForce = migrateFromDsh(newVault, { fromDir: oldWs, force: true });
  assert.ok(migForce.backedUp.some((b) => b.startsWith('HOT.md.bak.')));

  // Stale lock recovery
  const lockFile = path.join(newVault, '.cabinet.lock');
  fs.writeFileSync(lockFile, JSON.stringify({ pid: 9999999, ts: Date.now() - 60000 }), 'utf8');
  const lockRes = withVaultLock(newVault, () => 'recovered');
  assert.equal(lockRes, 'recovered');
  assert.equal(fs.existsSync(lockFile), false);
  ok('兼容旧 DSH 工作区结构，支持安全迁移与备份，并验证过期写锁自动恢复');
}

// 8. Adversarial regressions: scope preservation, regex safety, double supersede, binary archive, TOML safety, non-ASCII cli.mjs
{
  const root = tmpDir('adv');
  initVault(root);

  // Preserve main scope when updating existing main entry without passing scope
  const rMain = directRecord(root, {
    title: '主对话私有',
    fact: '私有策略 v1',
    targetLayer: 'HOT',
    hotId: 'M-01',
    scope: 'main',
    hotSummary: '私有策略 v1',
    explicitUserRequest: true,
  });
  directRecord(root, {
    title: '主对话私有更新',
    fact: '私有策略 v2',
    targetLayer: 'HOT',
    hotId: 'M-01',
    hotSummary: '私有策略 v2',
    explicitUserRequest: true,
  });
  const m01 = parseHot(readSafe(path.join(root, 'HOT.md'))).entries.find((e) => e.id === 'M-01');
  assert.equal(m01.scope, 'main', '更新已有 main 条目时不得降级成 all');

  // Regex metacharacters in forgetMemory must NOT wipe cards
  assert.throws(
    () => forgetMemory(root, { cardId: '.*', confirmedByUser: true }),
    /NOT_FOUND/
  );
  assert.equal(parseEvents(readSafe(path.join(root, 'EVENTS.md'))).length, 2);

  // Prevent double-supersede on already superseded card
  const sup1 = supersedeCard(root, {
    oldCardId: rMain.cardId,
    fact: '第一次替代',
    confirmedByUser: true,
  });
  assert.throws(
    () => supersedeCard(root, { oldCardId: rMain.cardId, fact: '禁止二次替代', confirmedByUser: true }),
    /已被/
  );
  assert.ok(sup1.newCardId);

  // Binary preservation in archive/ migration
  const binSrc = tmpDir('bin-src');
  fs.mkdirSync(path.join(binSrc, 'memory', 'archive'), { recursive: true });
  fs.writeFileSync(path.join(binSrc, 'memory', 'HOT.md'), '# 便签\n旧版无分段纯文本偏好。\n', 'utf8');
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
  fs.writeFileSync(path.join(binSrc, 'memory', 'archive', 'sample.png'), pngBytes);

  // Unscoped legacy HOT.md passes auditVault consistently with filterHotByScope
  assert.equal(auditVault(binSrc).ok, true);

  const binDest = tmpDir('bin-dest');
  initVault(binDest);
  migrateFromDsh(binDest, { fromDir: binSrc });
  const migratedBytes = fs.readFileSync(path.join(binDest, 'archive', 'sample.png'));
  assert.deepEqual(migratedBytes, pngBytes, 'archive/ 内二进制文件迁移不得损坏');

  // TOML upsert preserves [[projects]] and inline # comments and handles quoted target header
  const tomlPath = path.join(tmpDir('toml'), 'config.toml');
  fs.writeFileSync(
    tomlPath,
    [
      '[mcp_servers."memory_cabinet"] # old quoted',
      'command = "old"',
      '',
      '[[projects]] # keep me',
      'name = "demo"',
      '',
      '[memories] # keep me too',
      'use_memories = true',
      '',
    ].join('\n'),
    'utf8'
  );
  upsertCodexConfigToml(tomlPath);
  const afterToml = readSafe(tomlPath);
  assert.match(afterToml, /\[\[projects\]\]/);
  assert.match(afterToml, /use_memories = true/);
  assert.equal((afterToml.match(/\[mcp_servers\.memory_cabinet\]/g) || []).length, 1);

  // cli.mjs works from non-ASCII repository path ("记忆系统")
  const cliOut = execFileSync(process.execPath, [path.resolve('packages/core/cli.mjs'), 'audit', '--root', 'examples/synthetic'], {
    encoding: 'utf8',
  });
  assert.match(cliOut, /便签/);
  ok('对抗回归全部通过：scope 保真、正则防注入、禁止二次替代、二进制迁移、TOML 边界、中文路径 CLI');
}

// 9. Self-audit regressions: empty hotChars=0, placeholder U-01 reuse, dedupe candidates,
//    promote inherits targetLayer + semi-auto HOT gate, strict date/layer validation, legacy DSH forget cascade & dangling supersededBy
{
  const root = tmpDir('self-audit');
  initVault(root);

  // Empty vault must report 0 effective hotChars
  const emptyAudit = auditVault(root);
  assert.equal(emptyAudit.ok, true);
  assert.equal(emptyAudit.stats.hotChars, 0);

  // First HOT record without explicit hotId must reuse placeholder U-01 instead of jumping to U-03
  const firstHot = directRecord(root, {
    title: '首条便签',
    fact: '第一次写入便签应复用 U-01 占位槽。',
    targetLayer: 'HOT',
    hotSummary: '复用 U-01。',
    explicitUserRequest: true,
  });
  assert.equal(firstHot.hotId, 'U-01');

  // Strict validation rejects bad reviewBy, bad nowDate, bad targetLayer
  assert.throws(
    () =>
      directRecord(root, {
        fact: '非法复核日期',
        targetLayer: 'NOW',
        reviewBy: '两周后',
        explicitUserRequest: true,
      }),
    /reviewBy/
  );
  assert.throws(
    () =>
      directRecord(root, {
        fact: '非法公历日期',
        targetLayer: 'NOW',
        reviewBy: '2026-02-30',
        explicitUserRequest: true,
      }),
    /不是有效日历日期/
  );
  assert.throws(
    () =>
      directRecord(root, {
        fact: '非法层',
        targetLayer: 'INVALID_LAYER',
        explicitUserRequest: true,
      }),
    /无效的 targetLayer/
  );
  assert.throws(
    () =>
      directRecord(root, {
        fact: '非法 nowDate',
        targetLayer: 'EVENTS',
        nowDate: 'not-a-date',
        explicitUserRequest: true,
      }),
    /无效的日期/
  );

  // Candidate deduplication for pending & rejected rows
  const c1 = proposeCandidate(root, { observation: '回答先给结论再展开', targetLayer: 'HOT', client: 'codex' });
  const c1Dup = proposeCandidate(root, { observation: '回答先给结论再展开', targetLayer: 'HOT', client: 'antigravity' });
  assert.equal(c1Dup.duplicate, true);
  assert.equal(c1Dup.candidateId, c1.candidateId);
  assert.equal(parseCandidates(readSafe(path.join(root, 'CANDIDATES.md'))).length, 1);

  // semi-auto tier must NOT allow promoting a HOT-targeted candidate without confirmedByUser: true
  setAutonomyTier(root, 'semi-auto');
  assert.throws(
    () => promoteCandidate(root, { candidateId: c1.candidateId, confirmedByUser: false }),
    /MANDATE_REQUIRED/
  );
  // Confirmed promote without passing targetLayer inherits row.targetLayer ('HOT') and reuses placeholder U-02
  const c1Prom = promoteCandidate(root, { candidateId: c1.candidateId, confirmedByUser: true, client: 'codex' });
  assert.equal(c1Prom.hotId, 'U-02');

  // Rejected candidate also blocks identical re-propose unless allowDuplicate: true
  const c2 = proposeCandidate(root, { observation: '周三中午吃面', targetLayer: 'EVENTS' });
  rejectCandidate(root, { candidateId: c2.candidateId, reason: '一次性琐事' });
  const c2Dup = proposeCandidate(root, { observation: '周三中午吃面', targetLayer: 'EVENTS' });
  assert.equal(c2Dup.duplicate, true);
  assert.equal(c2Dup.candidateId, c2.candidateId);

  // Legacy DSH forget cascade (no refs: header, linked solely via card's 结论指针)
  const dshRoot = tmpDir('dsh-forget');
  fs.mkdirSync(path.join(dshRoot, 'memory'), { recursive: true });
  fs.writeFileSync(
    path.join(dshRoot, 'memory', 'HOT.md'),
    '# 便签\n\n### U-01｜all\n只属于 E-01 的旧偏好。\n\n### U-02｜all\n被 E-01 和 E-02 共同指向的旧偏好。\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(dshRoot, 'memory', 'EVENTS.md'),
    [
      '# 事件卡',
      '',
      '## E-2026-05-01-01｜旧卡一',
      '- 时间：2026-05-01 09:00',
      '- 出处：DSH',
      '- 事实：旧偏好一与共享偏好。',
      '- 结论指针：U-01、U-02',
      '',
      '## E-2026-05-02-01｜旧卡二',
      '- 时间：2026-05-02 09:00',
      '- 出处：DSH',
      '- 事实：仍在依赖 U-02。',
      '- 结论指针：U-02',
      '',
    ].join('\n'),
    'utf8'
  );
  const dshFgt = forgetMemory(dshRoot, { cardId: 'E-2026-05-01-01', confirmedByUser: true });
  assert.equal(dshFgt.cardRemoved, true);
  assert.deepEqual(dshFgt.removedHotIds, ['U-01']);
  assert.ok(dshFgt.warnings.some((w) => w.includes('U-02')), '共享旧便签 U-02 应保留并发出告警');
  const dshHotAfter = parseHot(readSafe(path.join(dshRoot, 'memory', 'HOT.md'))).entries.map((e) => e.id);
  assert.deepEqual(dshHotAfter, ['U-02']);

  // Deleting replacement card leaves old card with dangling supersededBy -> auditVault warns clearly
  const supRoot = tmpDir('sup-dangling');
  initVault(supRoot);
  const oldRec = directRecord(supRoot, { fact: '老决定', targetLayer: 'EVENTS', explicitUserRequest: true });
  const newRec = supersedeCard(supRoot, { oldCardId: oldRec.cardId, fact: '新决定', confirmedByUser: true });
  const supFgt = forgetMemory(supRoot, { cardId: newRec.newCardId, confirmedByUser: true });
  assert.ok(supFgt.warnings.some((w) => w.includes(oldRec.cardId)));
  const supAudit = auditVault(supRoot);
  assert.equal(supAudit.ok, true);
  assert.ok(supAudit.warnings.some((w) => w.includes(newRec.newCardId)));
  ok('深度自审回归全部通过：空库 0 字、U-01 复用、防重提议、继承建议层与半自动拦截、严格日期校验、旧 DSH 级联清理与悬空替代检测');
}

// 10. Real-world DSH export format compatibility (synthetic fixtures: multi-scope HOT, ## heading flush, Q- prefix, 4-col resolved table, extra archive files)
{
  const srcWs = tmpDir('dsh-real-shape');
  const srcMem = path.join(srcWs, 'memory');
  fs.mkdirSync(srcMem, { recursive: true });
  fs.writeFileSync(
    path.join(srcMem, 'HOT.md'),
    [
      '# 便签',
      '## 偏好',
      '### U-01｜critical｜all',
      '遇到不懂的地方先用大白话讲。',
      '## 规矩',
      '### M-01｜main',
      '仅主对话可见的内部规则。',
      '',
    ].join('\n'),
    'utf8'
  );
  fs.writeFileSync(
    path.join(srcMem, 'EVENTS.md'),
    '# 事件卡\n\n## E-2026-11-01-01 合成旧事件\n- 时间：2026-11-01\n- 来源：合成测试\n- 内容：验证旧版来源与内容字段解析。\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(srcMem, 'CANDIDATES.md'),
    [
      '# 候选',
      '## 待裁决',
      '| 编号 | 日期 | 观察到什么 | 来源 | 建议 | 状态 |',
      '|---|---|---|---|---|---|',
      '| Q-deadbeef01 | 2026-11-05 | 外部通道合成候选 | 外部端 | 待复核 | 待确认 |',
      '',
      '## 已作废',
      '| 编号 | 日期 | 内容 | 原因 |',
      '|---|---|---|---|',
      '| K-001 | 2026-11-04 | 一次性偏好合成样本 | 已确认不算长期规律 |',
      '',
    ].join('\n'),
    'utf8'
  );
  fs.writeFileSync(path.join(srcMem, 'CONFLICTS.md'), '# 合成冲突台账\n关键字：合成归档样本\n', 'utf8');
  fs.writeFileSync(path.join(srcWs, 'PROFILE.md'), '# 合成档案\n', 'utf8');

  const parsedHot = parseHot(readSafe(path.join(srcMem, 'HOT.md')));
  assert.equal(parsedHot.entries.length, 2);
  assert.doesNotMatch(parsedHot.entries[0].cleanBody, /## 规矩/);
  assert.match(filterHotByScope(readSafe(path.join(srcMem, 'HOT.md')), ['all']), /大白话/);
  assert.match(filterHotByScope(readSafe(path.join(srcMem, 'HOT.md')), ['critical']), /大白话/);

  const parsedEvents = parseEvents(readSafe(path.join(srcMem, 'EVENTS.md')));
  assert.equal(parsedEvents[0].source, '合成测试');
  assert.match(parsedEvents[0].fact, /旧版来源与内容字段/);

  const parsedCands = parseCandidates(readSafe(path.join(srcMem, 'CANDIDATES.md')));
  assert.equal(parsedCands.length, 2);
  const qRow = parsedCands.find((r) => r.id === 'Q-deadbeef01');
  const kRow = parsedCands.find((r) => r.id === 'K-001');
  assert.equal(qRow.isPending, true);
  assert.equal(kRow.isPending, false);

  const dstVault = tmpDir('dsh-real-dst');
  initVault(dstVault);
  const mig = migrateFromDsh(dstVault, { fromDir: srcWs });
  assert.ok(mig.copiedArchive.includes('dsh-legacy/memory/CONFLICTS.md'));
  assert.ok(mig.copiedArchive.includes('dsh-legacy/PROFILE.md'));
  const deepHits = searchVault(dstVault, { keywords: ['合成归档样本'], deep: true });
  assert.ok(deepHits.some((h) => h.id === 'archive/dsh-legacy/memory/CONFLICTS.md'));
  ok('真实 DSH 导出结构全面兼容：双范围便签、## 分段截断、Q- 编号、已作废 4 列表格及扩展档案自动归档深搜');
}

// 11. Hydrogen Round-2 regressions: .jsonl deep search + real line numbers + PRIVATE exclusion,
//     archive stats + multi-word overview query, CLI main-scope preservation, ID/newline injection defense,
//     multi-scope audit/preserve, multi-ref supersede safety
{
  const root = tmpDir('h2-reg');
  initVault(root);
  fs.writeFileSync(
    path.join(root, 'archive', 'chats.jsonl'),
    [
      JSON.stringify({ ts: '2026-08-01', text: '普通闲聊一行' }),
      JSON.stringify({ ts: '2026-08-02', text: '讨论了合成星辰芯片路线图' }),
    ].join('\n') + '\n',
    'utf8'
  );
  fs.writeFileSync(path.join(root, 'archive', 'PRIVATE.md'), '私密口令：绝密樱花测试\n', 'utf8');
  fs.writeFileSync(path.join(root, 'archive', 'notes.md'), '第一行无关\n第二行无关\n第三行含唯一星际锚点\n', 'utf8');

  // Deep search reaches .jsonl with real line #2, reaches .md with real line #3, excludes PRIVATE.md by default
  const jsonlHits = searchVault(root, { keywords: ['星辰芯片'], deep: true });
  assert.equal(jsonlHits[0].line, 2);
  assert.equal(jsonlHits[0].kind, 'archive-jsonl');
  const mdHits = searchVault(root, { keywords: ['星际锚点'], deep: true });
  assert.equal(mdHits[0].line, 3);
  assert.equal(searchVault(root, { keywords: ['绝密樱花'], deep: true }).length, 0);
  assert.equal(searchVault(root, { keywords: ['绝密樱花'], deep: true, includePrivate: true }).length, 1);

  // Overview exposes archive stats and supports multi-word whitespace query
  directRecord(root, {
    title: '多词检索验证',
    fact: '准备在秋季完成数字前端综合实验。',
    tags: ['数字IC'],
    targetLayer: 'HOT',
    hotId: 'U-01',
    scope: 'critical｜all',
    hotSummary: '双范围关键便签初版',
    explicitUserRequest: true,
  });
  const ov = buildOverview(root, { query: '秋季 综合' });
  assert.equal(ov.archive.totalFiles, 3);
  assert.equal(ov.matchedCards, 1);
  assert.equal(ov.hot.items[0].scope, 'critical｜all');

  // Updating dual-scope HOT without explicit scope preserves critical｜all
  const rDual2 = directRecord(root, {
    title: '双范围续写',
    fact: '第二条关联到同一个双范围便签的事实。',
    targetLayer: 'HOT',
    hotId: 'U-01',
    hotSummary: '双范围合并正文（两张卡共用）',
    explicitUserRequest: true,
  });
  const u01After = parseHot(readSafe(path.join(root, 'HOT.md'))).entries.find((e) => e.id === 'U-01');
  assert.deepEqual(u01After.scopes, ['critical', 'all']);
  assert.equal(u01After.refs.length, 2);

  // Supersede on multi-ref HOT without hotSummary preserves shared body and emits warning
  const supMulti = supersedeCard(root, {
    oldCardId: rDual2.cardId,
    fact: '单张卡片局部更正，不应覆盖共用便签全文',
    confirmedByUser: true,
  });
  assert.ok(supMulti.warnings.some((w) => w.includes('关联多张事件卡')));
  const u01PostSup = parseHot(readSafe(path.join(root, 'HOT.md'))).entries.find((e) => e.id === 'U-01');
  assert.match(u01PostSup.cleanBody, /双范围合并正文/);

  // CLI record updating an existing main entry without --scope preserves main
  directRecord(root, {
    fact: '主对话私有初始',
    targetLayer: 'HOT',
    hotId: 'M-01',
    scope: 'main',
    hotSummary: '私有初版',
    explicitUserRequest: true,
  });
  execFileSync(
    process.execPath,
    [path.resolve('packages/core/cli.mjs'), 'record', '--root', root, '--layer', 'HOT', '--hot-id', 'M-01', '--hot-summary', '私有二版', '--fact', '通过CLI更新', '--explicit'],
    { encoding: 'utf8' }
  );
  const m01Cli = parseHot(readSafe(path.join(root, 'HOT.md'))).entries.find((e) => e.id === 'M-01');
  assert.equal(m01Cli.scope, 'main', 'CLI 更新已有 main 便签时不得降级为 all');

  // Injection defense: invalid hotId & multiline source/tags
  assert.throws(
    () =>
      directRecord(root, {
        fact: '坏 ID',
        targetLayer: 'HOT',
        hotId: 'U-99\n### U-88',
        hotSummary: 'bad',
        explicitUserRequest: true,
      }),
    /无效的 hotId/
  );
  const cardsBefore = parseEvents(readSafe(path.join(root, 'EVENTS.md'))).length;
  directRecord(root, {
    fact: '测试来源换行清理',
    source: '正常来源\n## E-2099-01-01-99｜伪造卡',
    tags: ['安全\n- 伪造行'],
    targetLayer: 'EVENTS',
    explicitUserRequest: true,
  });
  assert.equal(parseEvents(readSafe(path.join(root, 'EVENTS.md'))).length, cardsBefore + 1);

  // Audit catches bad second scope token in dual-scope header
  fs.appendFileSync(path.join(root, 'HOT.md'), '\n### U-77｜critical｜badscope\n坏双标签测试\n', 'utf8');
  assert.equal(auditVault(root).ok, false);
  ok('第二轮对抗回归全通过：.jsonl 深搜与真实行号、私密归档隔离、归档统计、多词检索、CLI main 保真、防注入与双范围校验');
}

// 12. Incremental cross-client chat sync + Stop/boot recent directory + automatic conversation fallback search
{
  const root = tmpDir('chat-sync');
  initVault(root);
  directRecord(root, {
    title: '同步测试基础便签',
    fact: '确保记忆柜非空以便验证注入目录与外部范围隔离。',
    targetLayer: 'HOT',
    hotId: 'U-01',
    scope: 'all',
    hotSummary: '喜欢先给结论的大白话。',
    explicitUserRequest: true,
  });

  const brainDir = tmpDir('fake-brain');
  const agyConvDir = path.join(brainDir, 'conv-1111aaaa', '.system_generated', 'logs');
  fs.mkdirSync(agyConvDir, { recursive: true });
  const agyFullPath = path.join(agyConvDir, 'transcript_full.jsonl');
  const agyCompactPath = path.join(agyConvDir, 'transcript.jsonl');
  fs.writeFileSync(agyCompactPath, '{"step_index":0}\n', 'utf8');
  const longTail = '长文保留验证锚点7788'.repeat(500);
  fs.writeFileSync(
    agyFullPath,
    [
      JSON.stringify({
        step_index: 0,
        created_at: '2026-11-28T08:10:00Z',
        type: 'USER_INPUT',
        source: 'USER_EXPLICIT',
        content: '<USER_REQUEST>\n我们讨论一下玄武芯片架构选型\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nlocal\n</ADDITIONAL_METADATA>',
      }),
      JSON.stringify({
        step_index: 1,
        created_at: '2026-11-28T08:11:00Z',
        type: 'PLANNER_RESPONSE',
        thinking: 'internal reasoning should never be exported',
        tool_calls: [{ name: 'run_command' }],
        content: `玄武方案建议先做流水线切分验证。\n${longTail}`,
      }),
    ].join('\n') + '\n',
    'utf8'
  );

  // Subagent conversation with 0 user inputs must be skipped cleanly
  const subLogsDir = path.join(brainDir, 'sub-0000', '.system_generated', 'logs');
  fs.mkdirSync(subLogsDir, { recursive: true });
  fs.writeFileSync(
    path.join(subLogsDir, 'transcript.jsonl'),
    JSON.stringify({
      step_index: 0,
      created_at: '2026-11-28T08:12:00Z',
      type: 'PLANNER_RESPONSE',
      content: '纯后台子代理日志不应出现在近期对话目录里',
    }) + '\n',
    'utf8'
  );

  // Synthetic Codex rollout + Guardian review session
  const codexDir = tmpDir('fake-codex');
  fs.writeFileSync(
    path.join(codexDir, 'session_index.jsonl'),
    [
      JSON.stringify({ id: 'codex-2222', thread_name: '白虎总线仿真排查', updated_at: '2026-11-29T09:00:00Z' }),
      JSON.stringify({ id: 'codex-guard', thread_name: 'Guardian review', updated_at: '2026-11-29T09:05:00Z' }),
    ].join('\n') + '\n',
    'utf8'
  );
  const codexSessDir = path.join(codexDir, 'sessions', '2026', '11', '29');
  fs.mkdirSync(codexSessDir, { recursive: true });
  fs.writeFileSync(
    path.join(codexSessDir, 'rollout-2026-11-29T09-00-00-codex-2222.jsonl'),
    [
      JSON.stringify({ timestamp: '2026-11-29T09:00:00Z', type: 'session_meta', payload: { id: 'codex-2222' } }),
      JSON.stringify({
        timestamp: '2026-11-29T09:00:01Z',
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [
            { type: 'input_text', text: '<environment_context>\n<cwd>/tmp/demo</cwd>\n</environment_context>' },
            { type: 'input_text', text: '帮我查一下白虎总线时序为什么差了一拍' },
          ],
        },
      }),
      JSON.stringify({
        timestamp: '2026-11-29T09:00:05Z',
        type: 'response_item',
        payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '白虎总线是因为握手信号多打了一拍。' }] },
      }),
    ].join('\n') + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(codexSessDir, 'rollout-2026-11-29T09-05-00-codex-guard.jsonl'),
    [
      JSON.stringify({ timestamp: '2026-11-29T09:05:00Z', type: 'session_meta', payload: { id: 'codex-guard', parent_thread_id: 'codex-2222' } }),
      JSON.stringify({
        timestamp: '2026-11-29T09:05:01Z',
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'The following is the Codex agent history...' }] },
      }),
    ].join('\n') + '\n',
    'utf8'
  );

  // 1) Initial full sync
  const s1 = syncAllChats({ vaultRoot: root, brainDir, codexDir });
  assert.equal(s1.totalMessagesAdded, 4);
  const recentRaw = readSafe(path.join(root, 'logs', 'recent-chats.json'));
  const recentItems = JSON.parse(recentRaw).items;
  assert.equal(recentItems.length, 2);
  assert.equal(recentItems[0].conversationId, 'codex-2222');
  assert.equal(recentItems[1].conversationId, 'conv-1111aaaa');
  assert.equal(fs.existsSync(path.join(root, recentItems[1].relPath)), true);

  // Ensure thinking / metadata / subagent never leaked AND >7000 char answer is preserved completely
  const agyOutText = readSafe(path.join(root, recentItems[1].relPath));
  assert.doesNotMatch(agyOutText, /internal reasoning/);
  assert.doesNotMatch(agyOutText, /ADDITIONAL_METADATA/);
  assert.doesNotMatch(agyOutText, /已截断/);
  assert.equal((agyOutText.match(/长文保留验证锚点7788/g) || []).length, 500);
  const codexOutText = readSafe(path.join(root, recentItems[0].relPath));
  assert.doesNotMatch(codexOutText, /environment_context/);

  // 2) Incremental append sync on AGY via transcript.jsonl path (auto-upgrades to transcript_full.jsonl)
  fs.appendFileSync(
    agyFullPath,
    JSON.stringify({
      step_index: 2,
      created_at: '2026-11-29T10:00:00Z',
      type: 'USER_INPUT',
      source: 'USER_EXPLICIT',
      content: '<USER_REQUEST>\n那把麒麟时钟树也顺便验证一下\n</USER_REQUEST>',
    }) + '\n',
    'utf8'
  );
  const s2 = syncAntigravityTranscript({ vaultRoot: root, transcriptPath: agyCompactPath });
  assert.equal(s2.messagesAdded, 1);
  // Repeating unchanged sync writes nothing
  const s3 = syncAntigravityTranscript({ vaultRoot: root, transcriptPath: agyCompactPath });
  assert.equal(s3.updated, 0);

  // 3) Default boot stays clean; optional includeRecentChats works in main scope and is excluded in external scope
  const cleanBoot = buildInjectPayload({ vaultRoot: root, scopes: ['all', 'main', 'critical'], log: false });
  assert.doesNotMatch(cleanBoot.body, /【记忆柜·近期跨端对话】/);
  const mainInj = buildInjectPayload({
    vaultRoot: root,
    scopes: ['all', 'main', 'critical'],
    log: false,
    includeRecentChats: true,
  });
  assert.match(mainInj.body, /【记忆柜·近期跨端对话】/);
  assert.match(mainInj.body, /白虎总线仿真排查/);
  const extInj = buildInjectPayload({
    vaultRoot: root,
    scopes: ['all', 'critical'],
    log: false,
    includeRecentChats: true,
  });
  assert.doesNotMatch(extInj.body, /【记忆柜·近期跨端对话】/);

  // 4) searchVault without --deep auto-falls back to archive/conversations/ when core cards have 0 hits
  const autoHits = searchVault(root, { keywords: ['麒麟时钟树'], deep: false });
  assert.equal(autoHits.length, 1);
  assert.equal(autoHits[0].kind, 'archive-jsonl');
  assert.match(autoHits[0].snippet, /antigravity\/你/);
  ok('跨端完整问答同步、无截断保留、桌面清爽开局（含外端隔离）及无命中自动回搜全通过');
}

// 13. Red-team round-3 regressions: bigram non-short-circuit, sliding-window snippet around emoji,
//     readConversationLines traversal defense, searchVault scopes isolation, Codex non-deletion on quote,
//     stop-sync.mjs child process, overview conversations label, and TOML subtable preservation
{
  const root = tmpDir('rt3');
  initVault(root);
  directRecord(root, {
    title: '普通芯片笔记',
    fact: '芯片设计要注意时序与功耗。',
    targetLayer: 'HOT',
    hotId: 'U-01',
    scope: 'all',
    hotSummary: '关注芯片设计基础。',
    explicitUserRequest: true,
  });
  directRecord(root, {
    title: '主对话私人线',
    fact: '只有主对话可见的秘密代号青龙规划。',
    targetLayer: 'HOT',
    hotId: 'M-01',
    scope: 'main',
    hotSummary: '私人代号青龙规划仅主对话可见。',
    explicitUserRequest: true,
  });

  const brainDir = tmpDir('rt3-brain');
  const convLogs = path.join(brainDir, 'rt3-conv', '.system_generated', 'logs');
  fs.mkdirSync(convLogs, { recursive: true });
  const padding = '常规背景说明段落😊'.repeat(350);
  const fullPath = path.join(convLogs, 'transcript_full.jsonl');
  fs.writeFileSync(
    fullPath,
    JSON.stringify({
      step_index: 0,
      created_at: '2026-11-29T12:00:00Z',
      type: 'USER_INPUT',
      source: 'USER_EXPLICIT',
      content: `<USER_REQUEST>\n${padding}\n这里讨论玄武芯片第三阶段验证🎯与时序收敛\n${padding}\n</USER_REQUEST>`,
    }) + '\n',
    'utf8'
  );

  // Stop hook real subprocess sync under MEMORY_CABINET_HOME (must output {} and not touch global Codex)
  const stopRes = execFileSync(process.execPath, [path.resolve('adapters/antigravity/plugin/hooks/stop-sync.mjs')], {
    input: JSON.stringify({ transcriptPath: fullPath, workspacePaths: [root], conversationId: 'rt3-conv' }),
    env: { ...process.env, MEMORY_CABINET_HOME: root },
    encoding: 'utf8',
  });
  assert.equal(stopRes.trim(), '{}');

  // Search for 玄武芯片: HOT.md has "芯片" (2-char bigram hit), yet auto-fallback MUST still search archive/conversations/
  const fallbackHits = searchVault(root, { keywords: ['玄武芯片'], deep: false });
  const convHit = fallbackHits.find((h) => h.kind === 'archive-jsonl');
  assert.ok(convHit, '2字 bigram 命中旧卡时不得短路自动回搜');
  assert.match(convHit.snippet, /玄武芯片第三阶段验证🎯/);
  assert.doesNotMatch(convHit.snippet, /\uFFFD/);

  // Searching "antigravity" must NOT match synthetic prefix noise inside every message
  assert.equal(searchVault(root, { keywords: ['antigravity'], deep: false }).length, 0);

  // External scopes ['all', 'critical'] cannot read main HOT notes or main conversations via searchVault
  const extSearch = searchVault(root, { keywords: ['青龙规划'], scopes: ['all', 'critical'], deep: false });
  assert.equal(extSearch.length, 0);
  const extConvSearch = searchVault(root, { keywords: ['玄武芯片'], scopes: ['all', 'critical'], deep: false });
  assert.equal(extConvSearch.some((h) => h.kind === 'archive-jsonl'), false);

  // readConversationLines returns target line window and blocks ../ traversal
  const win = readConversationLines(root, { file: convHit.file, line: convHit.line, radius: 2 });
  assert.equal(win.startLine, 1);
  assert.match(win.text, /玄武芯片第三阶段验证/);
  assert.throws(() => readConversationLines(root, { file: '../../HOT.md', line: 1 }), /越权路径/);

  // Codex normal session citing review marker in turn 2 must NOT delete prior archived chat
  const codexDir = tmpDir('rt3-codex');
  const codexSessDir = path.join(codexDir, 'sessions', '2026', '11', '30');
  fs.mkdirSync(codexSessDir, { recursive: true });
  const codexFile = path.join(codexSessDir, 'rollout-2026-11-30T00-00-00-rt3-c0de.jsonl');
  fs.writeFileSync(
    codexFile,
    [
      JSON.stringify({ timestamp: '2026-11-30T00:00:00Z', type: 'session_meta', payload: { id: 'rt3-c0de' } }),
      JSON.stringify({
        timestamp: '2026-11-30T00:00:01Z',
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '正常讨论白玉模块验证' }] },
      }),
    ].join('\n') + '\n',
    'utf8'
  );
  syncAllChats({ vaultRoot: root, brainDir, codexDir });
  fs.appendFileSync(
    codexFile,
    JSON.stringify({
      timestamp: '2026-11-30T00:01:00Z',
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'The following is the Codex agent history 这是我贴进来的日志示例' }],
      },
    }) + '\n',
    'utf8'
  );
  syncAllChats({ vaultRoot: root, brainDir, codexDir });
  assert.equal(fs.existsSync(path.join(root, 'archive', 'conversations', 'codex', '2026-11', 'rt3-c0de.jsonl')), true);

  // overview labels conversations cleanly in Chinese
  const ov = buildOverview(root);
  const convGroup = ov.archive.groups.find((g) => g.name === 'conversations');
  assert.equal(convGroup?.label, '跨端对话原文');

  // upsertCodexConfigToml preserves custom subtables like [mcp_servers.memory_cabinet.env]
  const tomlPath = path.join(tmpDir('rt3-toml'), 'config.toml');
  fs.writeFileSync(
    tomlPath,
    '[mcp_servers.memory_cabinet]\ncommand = "old"\n\n[mcp_servers.memory_cabinet.env]\nMEMORY_CABINET_HOME = "~/custom"\n',
    'utf8'
  );
  upsertCodexConfigToml(tomlPath);
  const nextToml = readSafe(tomlPath);
  assert.match(nextToml, /\[mcp_servers\.memory_cabinet\.env\]/);
  assert.match(nextToml, /MEMORY_CABINET_HOME/);
  ok('红队第三轮对抗回归全通过：Stop子进程同步、bigram不短路、长文居中摘要、越权行读拦截、scopes隔离、Codex防误删、overview与TOML子段保护');
}

console.log(`\nCore: ${passed} passed`);
