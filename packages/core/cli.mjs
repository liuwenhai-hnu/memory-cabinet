#!/usr/bin/env node
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import {
  archiveExpiredNow,
  auditVault,
  buildInjectPayload,
  buildOverview,
  directRecord,
  forgetMemory,
  initVault,
  migrateFromDsh,
  parseEvents,
  promoteCandidate,
  proposeCandidate,
  readConversationLines,
  readSafe,
  rejectCandidate,
  resolveDataDir,
  resolveVaultRoot,
  searchVault,
  setAutonomyTier,
  supersedeCard,
  syncAllChats,
} from './src/index.mjs';

const HELP = `记忆柜 CLI (memory-cabinet)

用法：
  memory-cabinet init [--root <dir>] [--force]
  memory-cabinet boot [--root <dir>] [--project <dir>] [--scopes all,main,critical] [--client <name>] [--no-log]
  memory-cabinet brief <关键词...> [--brief] [--deep] [--include-superseded] [--scopes all,main,critical] [--limit 5] [--root <dir>]
  memory-cabinet read-card <E-YYYY-MM-DD-NN> [--root <dir>]
  memory-cabinet read-chat <archive/conversations/...jsonl> [--line 1] [--radius 4] [--json] [--root <dir>]
  memory-cabinet audit [--root <dir>] [--limit 3000] [--stale-days 7] [--json]
  memory-cabinet propose --obs "..." [--source "..."] [--layer EVENTS|HOT|NOW] [--advice "..."] [--client "..."] [--root <dir>]
  memory-cabinet promote --id <C-...> [--title "..."] [--fact "..."] [--layer EVENTS|HOT|NOW] [--hot-id U-01] [--scope all|main|critical] [--hot-summary "..."] [--review-by YYYY-MM-DD] [--confirm] [--root <dir>]
  memory-cabinet reject --id <C-...> [--reason "..."] [--root <dir>]
  memory-cabinet record --fact "..." [--title "..."] [--layer EVENTS|HOT|NOW] [--hot-id U-01] [--scope all] [--hot-summary "..."] [--review-by YYYY-MM-DD] [--tags a,b] [--explicit] [--root <dir>]
  memory-cabinet forget [--card <E-...>] [--hot-id <U-...>] [--reason "..."] [--confirm] [--root <dir>]
  memory-cabinet supersede --old <E-...> --fact "..." [--title "..."] [--hot-summary "..."] [--confirm] [--root <dir>]
  memory-cabinet archive-now --id <N-...> [--promote] [--note "..."] [--root <dir>]
  memory-cabinet set-autonomy <conservative|semi-auto|auto> [--root <dir>]
  memory-cabinet migrate --from <旧DSH工作区或memory目录> [--force] [--root <dir>]
  memory-cabinet sync-chats [--brain-dir <dir>] [--codex-dir <dir>] [--reset] [--json] [--root <dir>]
  memory-cabinet overview [--root <dir>] [--project <dir>] [--q <query>]
`;

function parseArgs(argv) {
  const flags = new Set();
  const opts = {};
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      positional.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    if (eq > 0) {
      opts[a.slice(2, eq)] = a.slice(eq + 1);
      continue;
    }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (['brief', 'deep', 'include-superseded', 'force', 'confirm', 'explicit', 'promote', 'json', 'no-log', 'reset', 'help'].includes(key)) {
      flags.add(key);
      continue;
    }
    if (next === undefined || next.startsWith('--')) {
      flags.add(key);
    } else {
      opts[key] = next;
      i += 1;
    }
  }
  return { flags, opts, positional };
}

function exitUsage(msg) {
  if (msg) console.error(msg);
  console.error(HELP);
  process.exit(2);
}

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv.includes('--help') || argv[0] === 'help') {
    console.log(HELP);
    process.exit(0);
  }

  const cmd = argv[0];
  const { flags, opts, positional } = parseArgs(argv.slice(1));
  const vaultRoot = resolveVaultRoot({ root: opts.root, cwd: process.cwd() });

  if (cmd === 'init') {
    const res = initVault(vaultRoot, { force: flags.has('force') });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'boot') {
    const scopes = opts.scopes ? opts.scopes.split(',').map((s) => s.trim()).filter(Boolean) : ['all', 'main', 'critical'];
    const res = buildInjectPayload({
      vaultRoot,
      projectDir: opts.project || process.cwd(),
      scopes,
      log: !flags.has('no-log'),
      client: opts.client || 'cli',
    });
    if (flags.has('json')) console.log(JSON.stringify(res, null, 2));
    else if (res.body) console.log(res.body);
    return;
  }

  if (cmd === 'brief') {
    if (!positional.length) exitUsage('请提供至少一个搜索关键词');
    const limit = opts.limit ? Number.parseInt(opts.limit, 10) : 5;
    if (!Number.isFinite(limit) || limit <= 0) exitUsage('--limit 需要正整数');
    const scopes = opts.scopes ? opts.scopes.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
    const hits = searchVault(vaultRoot, {
      keywords: positional,
      limit,
      deep: flags.has('deep'),
      includeSuperseded: flags.has('include-superseded'),
      scopes,
    });
    if (flags.has('json')) {
      console.log(JSON.stringify(hits, null, 2));
      return;
    }
    if (flags.has('brief')) {
      if (!hits.length) console.log('无命中');
      else console.log(`命中 ${hits.length} 条：${hits.map((h) => `[${h.id}] ${h.file}:${h.line}`).join('，')}`);
      return;
    }
    if (!hits.length) {
      console.log('（无命中）');
      return;
    }
    for (const h of hits) {
      console.log(`[${h.id}] ${h.title} (${h.file}:${h.line})\n  ${h.snippet}`);
    }
    return;
  }

  if (cmd === 'read-card') {
    const id = positional[0] || opts.id;
    if (!id) exitUsage('请提供事件卡编号，例如 E-2026-11-26-01');
    const eventsFile = path.join(resolveDataDir(vaultRoot), 'EVENTS.md');
    const cards = parseEvents(readSafe(eventsFile));
    const card = cards.find((c) => c.id === id);
    if (!card) {
      console.error(`未找到事件卡 ${id}`);
      process.exit(1);
    }
    if (flags.has('json')) console.log(JSON.stringify(card, null, 2));
    else console.log(`## ${card.id}｜${card.title}\n${card.fullBody}`);
    return;
  }

  if (cmd === 'read-chat') {
    const file = positional[0] || opts.file;
    if (!file) exitUsage('请提供对话文件路径，例如 archive/conversations/antigravity/2026-11/xxx.jsonl');
    const res = readConversationLines(vaultRoot, {
      file,
      line: opts.line,
      radius: opts.radius,
    });
    if (flags.has('json')) console.log(JSON.stringify(res, null, 2));
    else console.log(res.text);
    return;
  }

  if (cmd === 'audit') {
    const limitHotChars = opts.limit ? Number.parseInt(opts.limit, 10) : undefined;
    const staleDays = opts['stale-days'] ? Number.parseInt(opts['stale-days'], 10) : undefined;
    const res = auditVault(vaultRoot, { limitHotChars, staleDays });
    if (flags.has('json')) {
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.ok ? 0 : 1);
    }
    console.log(
      `便签 ${res.stats.hotChars}/${res.stats.hotLimit} 字（${res.stats.hotEntries} 条），近况 ${res.stats.nowActive} 活跃/${res.stats.nowExpired} 到期，事件卡 ${res.stats.eventCards} 张，候选 ${res.stats.pendingCandidates} 待裁决（${res.stats.staleCandidates} 超期）`
    );
    for (const e of res.errors) console.log(`✗ 错误：${e}`);
    for (const w of res.warnings) console.log(`! 提醒：${w}`);
    if (res.ok && !res.warnings.length) console.log('✓ 巡检全部通过');
    process.exit(res.ok ? 0 : 1);
  }

  if (cmd === 'propose') {
    const res = proposeCandidate(vaultRoot, {
      observation: opts.obs || positional.join(' '),
      source: opts.source || '对话观察',
      targetLayer: opts.layer || 'EVENTS',
      advice: opts.advice || '待本人确认是否晋升',
      client: opts.client || 'cli',
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'promote') {
    const tags = opts.tags ? opts.tags.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const res = promoteCandidate(vaultRoot, {
      candidateId: opts.id || positional[0],
      title: opts.title,
      fact: opts.fact,
      source: opts.source,
      client: opts.client || 'cli',
      tags,
      targetLayer: opts.layer,
      hotId: opts['hot-id'],
      scope: opts.scope,
      hotSummary: opts['hot-summary'],
      nowId: opts['now-id'],
      nowSummary: opts['now-summary'],
      reviewBy: opts['review-by'],
      confirmedByUser: flags.has('confirm'),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'reject') {
    const res = rejectCandidate(vaultRoot, {
      candidateId: opts.id || positional[0],
      reason: opts.reason || '暂不纳入长期记忆',
      client: opts.client || 'cli',
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'record') {
    const tags = opts.tags ? opts.tags.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const res = directRecord(vaultRoot, {
      title: opts.title,
      fact: opts.fact || positional.join(' '),
      source: opts.source || '用户明确要求记住',
      client: opts.client || 'cli',
      tags,
      targetLayer: opts.layer,
      hotId: opts['hot-id'],
      scope: opts.scope,
      hotSummary: opts['hot-summary'],
      nowId: opts['now-id'],
      nowSummary: opts['now-summary'],
      reviewBy: opts['review-by'],
      explicitUserRequest: flags.has('explicit') || flags.has('confirm'),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'forget') {
    const res = forgetMemory(vaultRoot, {
      cardId: opts.card || positional[0],
      hotId: opts['hot-id'],
      reason: opts.reason || '用户要求忘记',
      client: opts.client || 'cli',
      confirmedByUser: flags.has('confirm'),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'supersede') {
    const tags = opts.tags ? opts.tags.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const res = supersedeCard(vaultRoot, {
      oldCardId: opts.old || positional[0],
      title: opts.title,
      fact: opts.fact,
      source: opts.source || '观点/决定迭代',
      client: opts.client || 'cli',
      tags,
      hotSummary: opts['hot-summary'],
      confirmedByUser: flags.has('confirm'),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'archive-now') {
    const res = archiveExpiredNow(vaultRoot, {
      nowId: opts.id || positional[0],
      promoteToEvent: flags.has('promote'),
      note: opts.note || '',
      client: opts.client || 'cli',
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'set-autonomy') {
    const res = setAutonomyTier(vaultRoot, positional[0] || opts.tier);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'migrate') {
    const res = migrateFromDsh(vaultRoot, {
      fromDir: opts.from || positional[0],
      force: flags.has('force'),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'sync-chats') {
    const res = syncAllChats({
      vaultRoot,
      brainDir: opts['brain-dir'],
      codexDir: opts['codex-dir'],
      forceReset: flags.has('reset'),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'overview') {
    const res = buildOverview(vaultRoot, {
      projectDir: opts.project || process.cwd(),
      query: opts.q || '',
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'ui') {
    const mod = await import(pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../ui/server.mjs')).href);
    await mod.startUiCli(argv.slice(1));
    return;
  }

  if (cmd === 'mcp') {
    const mod = await import(pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../mcp-server/index.mjs')).href);
    await mod.startMcpServer();
    return;
  }

  exitUsage(`未知命令：${cmd}`);
}

const entryUrl = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (import.meta.url === entryUrl) {
  main().catch((err) => {
    console.error(err?.message || String(err));
    process.exit(1);
  });
}
