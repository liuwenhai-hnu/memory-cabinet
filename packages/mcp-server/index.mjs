#!/usr/bin/env node
import crypto from 'node:crypto';
import path from 'node:path';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import {
  archiveExpiredNow,
  auditVault,
  buildInjectPayload,
  buildOverview,
  directRecord,
  forgetMemory,
  initVault,
  parseEvents,
  promoteCandidate,
  proposeCandidate,
  readConversationLines,
  readSafe,
  rejectCandidate,
  resolveDataDir,
  resolveVaultRoot,
  searchVault,
  supersedeCard,
} from '../core/src/index.mjs';
import { renderCabinetHtml } from '../ui/render.mjs';

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const PANEL_TEMPLATE_HASH = crypto
  .createHash('sha256')
  .update(renderCabinetHtml({ initialOverview: null, embedded: true }))
  .digest('hex')
  .slice(0, 12);
const PANEL_RESOURCE_URI = `ui://memory-cabinet/panel-${PANEL_TEMPLATE_HASH}.html`;
const LEGACY_PANEL_RESOURCE_URI = 'ui://memory-cabinet/panel.html';
const PANEL_MIME_TYPE = 'text/html;profile=mcp-app';

const CABINET_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M9.5 12h5"/></svg>';
const CABINET_ICONS = [
  ['light', 'black'],
  ['dark', 'white'],
].map(([theme, color]) => ({
  src: `data:image/svg+xml,${encodeURIComponent(CABINET_SVG.replaceAll('currentColor', color))}`,
  mimeType: 'image/svg+xml',
  sizes: ['20x20'],
  theme,
}));

const TOOLS = [
  {
    name: 'memory_boot',
    description: '读取当前生效的便签（HOT.md，按可见范围过滤）、有效近况（NOW.md）与可选项目交接卡。开始新任务或需要了解用户偏好/近况时调用。',
    inputSchema: {
      type: 'object',
      properties: {
        scopes: {
          type: 'array',
          items: { type: 'string', enum: ['all', 'main', 'critical'] },
          description: '允许注入的可见范围，主对话默认 ["all","main","critical"]，外部通道或子代理用 ["all","critical"]',
        },
        projectDir: { type: 'string', description: '当前项目工作目录（用于读取项目交接卡 S0_HANDOFF.md）' },
        client: { type: 'string', description: '调用端名称，如 antigravity / codex / dsh' },
        root: { type: 'string', description: '可选：覆盖记忆柜路径（默认走全局 ~/.memory-cabinet）' },
      },
    },
  },
  {
    name: 'memory_brief',
    description:
      '按关键词在记忆柜中检索相关卡片（大小写不敏感，支持中英文），只返回卡号、标题与命中摘要；若核心卡片无命中，会自动检索已同步的跨端对话记录（archive/conversations/）。',
    inputSchema: {
      type: 'object',
      required: ['keywords'],
      properties: {
        keywords: {
          type: 'array',
          items: { type: 'string' },
          description: '检索关键词列表',
        },
        limit: { type: 'integer', minimum: 1, maximum: 20 },
        deep: { type: 'boolean', description: '是否深入检索 archive/（含旧档案与聊天记录 .jsonl）' },
        includeSuperseded: { type: 'boolean', description: '是否包含已被替代的历史旧卡' },
        includePrivate: { type: 'boolean', description: '是否包含 PRIVATE.md 等私密归档（默认 false，仅相关话题且主对话按需开启）' },
        scopes: {
          type: 'array',
          items: { type: 'string', enum: ['all', 'main', 'critical'] },
          description: '允许检索的可见范围，主对话默认 ["all","main","critical"]，外部通道传 ["all","critical"]',
        },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_read_card',
    description: '按事件卡编号（如 E-2026-11-26-01）读取完整事件卡正文。',
    inputSchema: {
      type: 'object',
      required: ['cardId'],
      properties: {
        cardId: { type: 'string' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_read_conversation',
    description: '只读读取已同步跨端对话（archive/conversations/*.jsonl）中命中的第 N 行及前后上下文。',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', description: 'memory_brief 返回的对话文件路径' },
        line: { type: 'integer', minimum: 1, description: '目标命中行号（默认 1）' },
        radius: { type: 'integer', minimum: 0, maximum: 20, description: '前后各多读几行（默认 4，最大 20）' },
        charOffset: { type: 'integer', minimum: 0, description: '当单条回答超过 10000 字时用于续读的起始字偏移量' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_audit',
    description: '运行记忆柜健康巡检：检查便签字数上限、悬空指针、超 7 天未裁决候选、以及到期近况。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_propose',
    description: '把可能值得长期记住的观察写入 CANDIDATES.md 候选区，等待本人点头确认（默认安全入口，不改正式记忆）。',
    inputSchema: {
      type: 'object',
      required: ['observation'],
      properties: {
        observation: { type: 'string', description: '观察到的事实或偏好' },
        source: { type: 'string', description: '出处说明' },
        targetLayer: { type: 'string', enum: ['EVENTS', 'HOT', 'NOW'] },
        advice: { type: 'string', description: '建议处理方式' },
        allowDuplicate: { type: 'boolean', description: '是否允许重复写入相似候选（默认 false，自动防重）' },
        client: { type: 'string' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_promote',
    description: '把候选区条目录入正式记忆（EVENTS.md，按需更新 HOT.md 或 NOW.md）。默认保守档必须 confirmedByUser=true 才可执行。',
    inputSchema: {
      type: 'object',
      required: ['candidateId'],
      properties: {
        candidateId: { type: 'string' },
        title: { type: 'string' },
        fact: { type: 'string' },
        source: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        targetLayer: { type: 'string', enum: ['EVENTS', 'HOT', 'NOW'] },
        hotId: { type: 'string' },
        scope: { type: 'string', enum: ['all', 'main', 'critical'] },
        hotSummary: { type: 'string' },
        nowId: { type: 'string' },
        nowSummary: { type: 'string' },
        reviewBy: { type: 'string', description: 'YYYY-MM-DD' },
        confirmedByUser: { type: 'boolean', description: '是否已获本人明确同意' },
        client: { type: 'string' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_reject',
    description: '驳回某条候选记忆并保留原因，避免其他端 AI 重复提议。',
    inputSchema: {
      type: 'object',
      required: ['candidateId'],
      properties: {
        candidateId: { type: 'string' },
        reason: { type: 'string' },
        client: { type: 'string' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_record',
    description: '当用户明确说「记住这个」时直接记入正式记忆（也可同时更新便签或近况板）。',
    inputSchema: {
      type: 'object',
      required: ['fact'],
      properties: {
        title: { type: 'string' },
        fact: { type: 'string' },
        source: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        targetLayer: { type: 'string', enum: ['EVENTS', 'HOT', 'NOW'] },
        hotId: { type: 'string' },
        scope: { type: 'string', enum: ['all', 'main', 'critical'] },
        hotSummary: { type: 'string' },
        nowId: { type: 'string' },
        nowSummary: { type: 'string' },
        reviewBy: { type: 'string' },
        explicitUserRequest: { type: 'boolean' },
        client: { type: 'string' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_forget',
    description: '彻底删除某条事件卡，并联动清理 HOT.md / NOW.md 中引用它的便签条目。必须 confirmedByUser=true。',
    inputSchema: {
      type: 'object',
      properties: {
        cardId: { type: 'string' },
        hotId: { type: 'string' },
        reason: { type: 'string' },
        confirmedByUser: { type: 'boolean' },
        client: { type: 'string' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_supersede',
    description: '用新决定/新结论替代旧事件卡：保留旧卡作为演变历史并标为已被替代，同时自动更新便签指针。必须 confirmedByUser=true。',
    inputSchema: {
      type: 'object',
      required: ['oldCardId', 'fact'],
      properties: {
        oldCardId: { type: 'string' },
        title: { type: 'string' },
        fact: { type: 'string' },
        hotSummary: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        confirmedByUser: { type: 'boolean' },
        client: { type: 'string' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_archive_now',
    description: '清理已到期或已完成的近况条目（NOW.md），可选同时沉淀为事件卡。',
    inputSchema: {
      type: 'object',
      required: ['nowId'],
      properties: {
        nowId: { type: 'string' },
        promoteToEvent: { type: 'boolean' },
        note: { type: 'string' },
        client: { type: 'string' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'memory_open_panel',
    title: '记忆柜',
    icons: CABINET_ICONS,
    description: '打开只读《记忆柜》面板，查看便签、近况、事件卡、候选与巡检记录。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        projectDir: { type: 'string' },
        root: { type: 'string' },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    _meta: {
      ui: { resourceUri: PANEL_RESOURCE_URI, visibility: ['app', 'model'] },
      'openai/ui': { entrypoints: [{ type: 'global' }] },
    },
  },
];

function ensureVaultExists(vaultRoot) {
  const dataDir = resolveDataDir(vaultRoot);
  if (!readSafe(path.join(dataDir, 'HOT.md')) && !readSafe(path.join(dataDir, 'EVENTS.md'))) {
    initVault(vaultRoot, { force: false });
  }
}

function handleToolCall(name, rawArgs) {
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  const vaultRoot = resolveVaultRoot({
    root: typeof args.root === 'string' ? args.root : undefined,
    cwd: typeof args.projectDir === 'string' ? args.projectDir : process.cwd(),
  });

  switch (name) {
    case 'memory_boot': {
      const scopes = Array.isArray(args.scopes)
        ? args.scopes.filter((s) => typeof s === 'string' && s.trim())
        : ['all', 'main', 'critical'];
      const payload = buildInjectPayload({
        vaultRoot,
        projectDir: typeof args.projectDir === 'string' ? args.projectDir : undefined,
        scopes,
        client: typeof args.client === 'string' ? args.client : 'mcp',
        log: true,
      });
      return {
        content: [{ type: 'text', text: payload.body || '（记忆柜目前为空或仅含初始模板，暂无可注入的长期记忆。）' }],
        structuredContent: payload,
      };
    }

    case 'memory_brief': {
      const keywords = Array.isArray(args.keywords)
        ? args.keywords.filter((k) => typeof k === 'string' && k.trim())
        : typeof args.keywords === 'string' && args.keywords.trim()
          ? [args.keywords.trim()]
          : [];
      if (!keywords.length) {
        return { isError: true, content: [{ type: 'text', text: 'keywords 必须是非空字符串数组' }] };
      }
      const rawLimit = args.limit === undefined ? 5 : Number(args.limit);
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(20, Math.floor(rawLimit)) : 5;
      const scopes = Array.isArray(args.scopes)
        ? args.scopes.filter((s) => typeof s === 'string' && s.trim())
        : undefined;
      const hits = searchVault(vaultRoot, {
        keywords,
        limit,
        deep: Boolean(args.deep),
        includeSuperseded: Boolean(args.includeSuperseded),
        includePrivate: args.includePrivate === true,
        scopes,
      });
      const text = hits.length
        ? hits.map((h) => `[${h.id}] ${h.title} (${h.file}:${h.line})\n  ${h.snippet}`).join('\n')
        : '（无命中）';
      return { content: [{ type: 'text', text }], structuredContent: { hits } };
    }

    case 'memory_read_card': {
      const cardId = typeof args.cardId === 'string' ? args.cardId.trim() : '';
      if (!cardId) return { isError: true, content: [{ type: 'text', text: 'cardId 必须是非空字符串' }] };
      const eventsFile = path.join(resolveDataDir(vaultRoot), 'EVENTS.md');
      const cards = parseEvents(readSafe(eventsFile));
      const card = cards.find((c) => c.id === cardId);
      if (!card) {
        return { isError: true, content: [{ type: 'text', text: `未找到事件卡 ${cardId}` }] };
      }
      return {
        content: [{ type: 'text', text: `## ${card.id}｜${card.title}\n${card.fullBody}` }],
        structuredContent: card,
      };
    }

    case 'memory_read_conversation': {
      const file = typeof args.file === 'string' ? args.file.trim() : '';
      if (!file) return { isError: true, content: [{ type: 'text', text: 'file 必须是非空字符串' }] };
      const res = readConversationLines(vaultRoot, {
        file,
        line: args.line,
        radius: args.radius,
        charOffset: args.charOffset,
      });
      return {
        content: [{ type: 'text', text: res.text || '（该行范围暂无内容）' }],
        structuredContent: res,
      };
    }

    case 'memory_audit': {
      const audit = auditVault(vaultRoot);
      return { content: [{ type: 'text', text: JSON.stringify(audit, null, 2) }], structuredContent: audit };
    }

    case 'memory_propose': {
      ensureVaultExists(vaultRoot);
      const res = proposeCandidate(vaultRoot, {
        observation: typeof args.observation === 'string' ? args.observation : '',
        source: typeof args.source === 'string' ? args.source : undefined,
        targetLayer: typeof args.targetLayer === 'string' ? args.targetLayer : undefined,
        advice: typeof args.advice === 'string' ? args.advice : undefined,
        allowDuplicate: args.allowDuplicate === true,
        client: typeof args.client === 'string' ? args.client : 'mcp',
      });
      return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }], structuredContent: res };
    }

    case 'memory_promote': {
      ensureVaultExists(vaultRoot);
      const tags = Array.isArray(args.tags) ? args.tags.filter((t) => typeof t === 'string') : [];
      const res = promoteCandidate(vaultRoot, {
        candidateId: typeof args.candidateId === 'string' ? args.candidateId : undefined,
        title: typeof args.title === 'string' ? args.title : undefined,
        fact: typeof args.fact === 'string' ? args.fact : undefined,
        source: typeof args.source === 'string' ? args.source : undefined,
        client: typeof args.client === 'string' ? args.client : 'mcp',
        tags,
        targetLayer: typeof args.targetLayer === 'string' ? args.targetLayer : undefined,
        hotId: typeof args.hotId === 'string' ? args.hotId : undefined,
        scope: typeof args.scope === 'string' ? args.scope : undefined,
        hotSummary: typeof args.hotSummary === 'string' ? args.hotSummary : undefined,
        nowId: typeof args.nowId === 'string' ? args.nowId : undefined,
        nowSummary: typeof args.nowSummary === 'string' ? args.nowSummary : undefined,
        reviewBy: typeof args.reviewBy === 'string' ? args.reviewBy : undefined,
        confirmedByUser: args.confirmedByUser === true,
      });
      return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }], structuredContent: res };
    }

    case 'memory_reject': {
      ensureVaultExists(vaultRoot);
      const res = rejectCandidate(vaultRoot, {
        candidateId: typeof args.candidateId === 'string' ? args.candidateId : undefined,
        reason: typeof args.reason === 'string' ? args.reason : undefined,
        client: typeof args.client === 'string' ? args.client : 'mcp',
      });
      return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }], structuredContent: res };
    }

    case 'memory_record': {
      ensureVaultExists(vaultRoot);
      const tags = Array.isArray(args.tags) ? args.tags.filter((t) => typeof t === 'string') : [];
      const res = directRecord(vaultRoot, {
        title: typeof args.title === 'string' ? args.title : undefined,
        fact: typeof args.fact === 'string' ? args.fact : undefined,
        source: typeof args.source === 'string' ? args.source : undefined,
        client: typeof args.client === 'string' ? args.client : 'mcp',
        tags,
        targetLayer: typeof args.targetLayer === 'string' ? args.targetLayer : undefined,
        hotId: typeof args.hotId === 'string' ? args.hotId : undefined,
        scope: typeof args.scope === 'string' ? args.scope : undefined,
        hotSummary: typeof args.hotSummary === 'string' ? args.hotSummary : undefined,
        nowId: typeof args.nowId === 'string' ? args.nowId : undefined,
        nowSummary: typeof args.nowSummary === 'string' ? args.nowSummary : undefined,
        reviewBy: typeof args.reviewBy === 'string' ? args.reviewBy : undefined,
        explicitUserRequest: args.explicitUserRequest === true,
      });
      return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }], structuredContent: res };
    }

    case 'memory_forget': {
      const res = forgetMemory(vaultRoot, {
        cardId: typeof args.cardId === 'string' ? args.cardId : undefined,
        hotId: typeof args.hotId === 'string' ? args.hotId : undefined,
        reason: typeof args.reason === 'string' ? args.reason : undefined,
        client: typeof args.client === 'string' ? args.client : 'mcp',
        confirmedByUser: args.confirmedByUser === true,
      });
      return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }], structuredContent: res };
    }

    case 'memory_supersede': {
      const tags = Array.isArray(args.tags) ? args.tags.filter((t) => typeof t === 'string') : [];
      const res = supersedeCard(vaultRoot, {
        oldCardId: typeof args.oldCardId === 'string' ? args.oldCardId : undefined,
        title: typeof args.title === 'string' ? args.title : undefined,
        fact: typeof args.fact === 'string' ? args.fact : undefined,
        source: typeof args.source === 'string' ? args.source : undefined,
        client: typeof args.client === 'string' ? args.client : 'mcp',
        tags,
        hotSummary: typeof args.hotSummary === 'string' ? args.hotSummary : undefined,
        nowSummary: typeof args.nowSummary === 'string' ? args.nowSummary : undefined,
        confirmedByUser: args.confirmedByUser === true,
      });
      return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }], structuredContent: res };
    }

    case 'memory_archive_now': {
      const res = archiveExpiredNow(vaultRoot, {
        nowId: typeof args.nowId === 'string' ? args.nowId : undefined,
        promoteToEvent: args.promoteToEvent === true,
        note: typeof args.note === 'string' ? args.note : undefined,
        client: typeof args.client === 'string' ? args.client : 'mcp',
      });
      return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }], structuredContent: res };
    }

    case 'memory_open_panel': {
      const overview = buildOverview(vaultRoot, { projectDir: args.projectDir, query: args.query || '' });
      return {
        content: [
          {
            type: 'text',
            text: `只读记忆柜概览：便签 ${overview.hot.entries} 条，近况 ${overview.now.activeCount} 条，事件卡 ${overview.totalCards} 张，待裁决 ${overview.candidates.pending.length} 条。`,
          },
        ],
        structuredContent: overview,
        _meta: {
          ui: { resourceUri: PANEL_RESOURCE_URI },
        },
      };
    }

    default:
      return { isError: true, content: [{ type: 'text', text: `未知工具：${name}` }] };
  }
}

export function processJsonRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }

  const { id, method, params } = msg;

  // Notifications without id receive no response
  if (id === undefined || id === null) {
    return null;
  }

  if (method === 'initialize') {
    const clientVer = params?.protocolVersion;
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(clientVer) ? clientVer : SUPPORTED_PROTOCOL_VERSIONS[0];
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: {
          name: 'memory-cabinet',
          title: '记忆柜',
          version: '1.0.0',
        },
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }

  if (method === 'tools/call') {
    try {
      const result = handleToolCall(params?.name, params?.arguments || {});
      return { jsonrpc: '2.0', id, result };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err?.message || String(err) }],
        },
      };
    }
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          {
            uri: PANEL_RESOURCE_URI,
            name: '记忆柜',
            description: '纯只读 HTML 视图，展示便签、近况、事件卡、候选与审计记录',
            mimeType: PANEL_MIME_TYPE,
            _meta: { ui: {} },
          },
        ],
      },
    };
  }

  if (method === 'resources/templates/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resourceTemplates: [],
      },
    };
  }

  if (method === 'resources/read') {
    const uri = params?.uri;
    if (uri !== PANEL_RESOURCE_URI && uri !== LEGACY_PANEL_RESOURCE_URI) {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: `未知资源 URI：${uri}` } };
    }
    try {
      const vaultRoot = resolveVaultRoot({ cwd: process.cwd() });
      const overview = buildOverview(vaultRoot);
      const html = renderCabinetHtml({ initialOverview: overview, embedded: true });
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: PANEL_MIME_TYPE,
              text: html,
              _meta: { ui: {} },
            },
          ],
        },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: `Internal error: ${err?.message || String(err)}` },
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

export async function startMcpServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let response;
    try {
      const msg = JSON.parse(trimmed);
      response = processJsonRpcMessage(msg);
    } catch (err) {
      response = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: `Parse error: ${err?.message || err}` },
      };
    }
    if (response) {
      process.stdout.write(JSON.stringify(response) + '\n');
    }
  });
}

const entryUrl = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (import.meta.url === entryUrl) {
  startMcpServer().catch((err) => {
    process.stderr.write(`[memory-cabinet-mcp] ${err?.stack || err}\n`);
    process.exit(1);
  });
}
