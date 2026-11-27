/**
 * Strictly read-only HTML UI renderer shared by packages/ui/server.mjs and MCP ui:// resources.
 * Zero external CDN dependencies, container nesting <= 3 levels, XSS-safe DOM rendering.
 */
export function renderCabinetHtml({ initialOverview = null, embedded = false } = {}) {
  const bootstrapJson = initialOverview ? JSON.stringify(initialOverview).replace(/</g, '\\u003c') : 'null';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>记忆柜 · 只读面板</title>
<style>
  :root {
    --mc-bg: #f6f7f9;
    --mc-surface: #ffffff;
    --mc-surface-2: #f0f2f5;
    --mc-fg: #181c23;
    --mc-muted: #5d6675;
    --mc-line: #e2e6ee;
    --mc-accent: #2563eb;
    --mc-ok: #16a34a;
    --mc-warn: #d97706;
    --mc-err: #dc2626;
    --mc-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
  :root[data-theme="dark"] {
    --mc-bg: #0c0e13;
    --mc-surface: #141821;
    --mc-surface-2: #10141c;
    --mc-fg: #eef2f9;
    --mc-muted: #b8c2d4;
    --mc-line: #323d52;
    --mc-accent: #7ab4ff;
    --mc-ok: #3ddc84;
    --mc-warn: #fbbf24;
    --mc-err: #f87171;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--mc-bg);
    color: var(--mc-fg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
    font-size: 14px;
    line-height: 1.6;
  }
  .shell { max-width: 960px; margin: 0 auto; padding: 18px 20px 48px; }
  .topbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .title { margin: 0; font-size: 17px; font-weight: 650; }
  .pill {
    font-size: 12px; padding: 2px 9px; border-radius: 999px;
    border: 1px solid var(--mc-line); color: var(--mc-muted); background: var(--mc-surface);
  }
  .pill.ok { color: var(--mc-ok); border-color: color-mix(in srgb, var(--mc-ok) 35%, var(--mc-line)); }
  .pill.warn { color: var(--mc-warn); border-color: color-mix(in srgb, var(--mc-warn) 40%, var(--mc-line)); }
  .pill.err { color: var(--mc-err); border-color: color-mix(in srgb, var(--mc-err) 40%, var(--mc-line)); }
  .spacer { margin-left: auto; }
  .btn {
    border: 1px solid var(--mc-line); background: var(--mc-surface); color: var(--mc-fg);
    border-radius: 8px; padding: 5px 11px; font-size: 12.5px; cursor: pointer;
  }
  .btn:hover { border-color: var(--mc-accent); }
  .meta-line { margin-top: 6px; font-size: 12px; color: var(--mc-muted); display: flex; gap: 12px; flex-wrap: wrap; }
  .kpis {
    display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 14px;
  }
  @media (max-width: 640px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .kpi {
    background: var(--mc-surface); border: 1px solid var(--mc-line); border-radius: 10px; padding: 11px 13px;
  }
  .kpi-label { font-size: 12px; color: var(--mc-muted); }
  .kpi-val { font-size: 21px; font-weight: 650; margin: 2px 0; }
  .kpi-sub { font-size: 11.5px; color: var(--mc-muted); }
  .tabs {
    display: flex; gap: 18px; margin-top: 16px; border-bottom: 1px solid var(--mc-line); overflow-x: auto;
  }
  .tab {
    background: none; border: none; border-bottom: 2px solid transparent; padding: 8px 2px;
    font-size: 13.5px; color: var(--mc-muted); cursor: pointer; white-space: nowrap;
  }
  .tab.active { color: var(--mc-fg); font-weight: 600; border-bottom-color: var(--mc-accent); }
  .content { margin-top: 14px; }
  .panel {
    background: var(--mc-surface); border: 1px solid var(--mc-line); border-radius: 10px; padding: 14px 16px;
  }
  .card {
    background: var(--mc-surface); border: 1px solid var(--mc-line); border-radius: 10px; padding: 13px 15px; margin-bottom: 10px;
  }
  .card-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .code-id { font-family: var(--mc-mono); font-size: 12px; color: var(--mc-accent); font-weight: 600; }
  .card-title { font-weight: 600; font-size: 14px; }
  .pre {
    margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere;
    font-family: var(--mc-mono); font-size: 12.5px; line-height: 1.65;
  }
  .search-row { display: flex; gap: 8px; margin-bottom: 12px; }
  .input {
    flex: 1; min-width: 0; padding: 7px 11px; border-radius: 8px;
    border: 1px solid var(--mc-line); background: var(--mc-surface); color: var(--mc-fg); font-size: 13px;
  }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--mc-line); vertical-align: top; }
  th { color: var(--mc-muted); font-weight: 500; }
  .empty { text-align: center; padding: 28px 16px; color: var(--mc-muted); }
  .empty strong { display: block; color: var(--mc-fg); font-size: 15px; margin-bottom: 6px; }
  details { margin-top: 12px; }
  summary { cursor: pointer; font-size: 13px; color: var(--mc-muted); }
</style>
</head>
<body>
<main class="shell" id="app"></main>
<script type="module">
(() => {
  const EMBEDDED = ${embedded ? 'true' : 'false'};
  let data = ${bootstrapJson};
  let activeTab = 'hot';
  let searchQ = '';
  let errMsg = '';
  let loading = false;
  let mcpAppReady = false;
  let rpcNextId = 0;
  const rpcPending = new Map();
  const initRequestIds = new Set();
  let initRetryTimer = null;

  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const setTheme = (t) => document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light');
  setTheme(prefersDark ? 'dark' : 'light');

  function postHost(msg) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, '*');
      }
    } catch {
      /* ignore */
    }
  }

  function rpcRequest(method, params, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const id = rpcNextId++;
      const timer = setTimeout(() => {
        rpcPending.delete(id);
        reject(new Error('MCP Apps 请求超时：' + method));
      }, timeoutMs);
      rpcPending.set(id, {
        resolve: (res) => { clearTimeout(timer); resolve(res); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      postHost({ jsonrpc: '2.0', id, method, params });
    });
  }

  window.addEventListener('message', (ev) => {
    const msg = ev?.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'theme-change' && (msg.theme === 'dark' || msg.theme === 'light')) {
      setTheme(msg.theme);
    }
    if (msg.jsonrpc !== '2.0') return;

    // 1. JSON-RPC response to our outgoing request (ui/initialize, tools/call)
    if (msg.id !== undefined && msg.id !== null && !msg.method) {
      if (initRequestIds.has(msg.id)) {
        initRequestIds.clear();
        if (initRetryTimer) { clearInterval(initRetryTimer); initRetryTimer = null; }
        if (msg.error) {
          errMsg = '宿主握手返回错误：' + (msg.error.message || JSON.stringify(msg.error));
          render();
        } else if (!mcpAppReady) {
          completeMcpHandshake(msg.result);
        }
        return;
      }
      const waiter = rpcPending.get(msg.id);
      if (waiter) {
        rpcPending.delete(msg.id);
        if (msg.error) waiter.reject(new Error(msg.error.message || 'MCP Apps error'));
        else waiter.resolve(msg.result);
      }
      return;
    }

    // 2. Host-initiated JSON-RPC requests (ping, teardown)
    if (msg.id !== undefined && msg.id !== null && msg.method) {
      if (msg.method === 'ping' || msg.method === 'ui/resource-teardown') {
        postHost({ jsonrpc: '2.0', id: msg.id, result: {} });
      }
      return;
    }

    // 3. Host notifications (theme changes & live tool results)
    if (msg.method === 'ui/notifications/host-context-changed') {
      const nextTheme = msg.params?.theme;
      if (nextTheme === 'dark' || nextTheme === 'light') {
        setTheme(nextTheme);
      }
    } else if (msg.method === 'ui/notifications/tool-result') {
      const liveOverview = msg.params?.structuredContent;
      if (liveOverview && typeof liveOverview === 'object' && liveOverview.hot) {
        data = liveOverview;
        render();
      }
    }
  });

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'className') node.className = v;
      else if (k === 'textContent') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else node.setAttribute(k, String(v));
    }
    for (const ch of Array.isArray(children) ? children : [children]) {
      if (ch === null || ch === undefined || ch === false) continue;
      node.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch);
    }
    return node;
  }

  async function refresh({ silent = false, useQuery = false } = {}) {
    if (EMBEDDED) {
      if (!mcpAppReady) return;
      if (!silent) {
        loading = true;
        errMsg = '';
        render();
      }
      try {
        const res = await rpcRequest('tools/call', {
          name: 'memory_open_panel',
          arguments: useQuery && searchQ.trim() ? { query: searchQ.trim() } : {},
        });
        if (res?.isError) {
          const msgText = res?.content?.[0]?.text || '工具调用返回错误';
          throw new Error(msgText);
        }
        const next = res?.structuredContent;
        if (next && typeof next === 'object' && next.hot) {
          data = next;
        }
      } catch (e) {
        if (!silent) errMsg = '刷新失败：' + (e?.message || String(e));
      } finally {
        if (!silent) loading = false;
        render();
      }
      return;
    }
    loading = true;
    errMsg = '';
    render();
    try {
      const url = searchQ ? '/api/overview?q=' + encodeURIComponent(searchQ) : '/api/overview';
      const resp = await fetch(url, { cache: 'no-store' });
      if (!resp.ok) throw new Error('读取失败（HTTP ' + resp.status + '）');
      data = await resp.json();
    } catch (e) {
      errMsg = e?.message || String(e);
    } finally {
      loading = false;
      render();
    }
  }

  function completeMcpHandshake(initRes) {
    if (mcpAppReady) return;
    const hostTheme = initRes?.hostContext?.theme;
    if (hostTheme === 'dark' || hostTheme === 'light') {
      setTheme(hostTheme);
    }
    postHost({ jsonrpc: '2.0', method: 'ui/notifications/initialized' });
    mcpAppReady = true;
    render();
    refresh({ silent: true });
  }

  function connectMcpApp() {
    if (!EMBEDDED || !window.parent || window.parent === window) return;
    let attempts = 0;
    const sendInit = () => {
      if (mcpAppReady) return;
      const id = rpcNextId++;
      initRequestIds.add(id);
      postHost({
        jsonrpc: '2.0',
        id,
        method: 'ui/initialize',
        params: {
          appCapabilities: {},
          appInfo: { name: 'memory-cabinet', version: '1.0.0' },
          protocolVersion: '2026-01-26',
        },
      });
      attempts += 1;
      if (attempts >= 8 && initRetryTimer) {
        clearInterval(initRetryTimer);
        initRetryTimer = null;
        if (!mcpAppReady && typeof console !== 'undefined' && console.warn) {
          console.warn('[memory-cabinet] MCP Apps handshake no reply after 8 tries');
        }
      }
    };
    sendInit();
    initRetryTimer = setInterval(sendInit, 500);
  }

  function renderEmptyBanner() {
    return el('div', { className: 'panel empty' }, [
      el('strong', { textContent: '记忆房间已布置好' }),
      el('div', { textContent: '现在还是空的，不会往对话里塞任何无效模板。你可以：' }),
      el('div', { style: 'margin-top:8px;', textContent: '1. 在聊天里对 AI 说一句「记住这个：……」；或 2. 用 migrate 命令把旧 DSH 记忆迁进来。' }),
    ]);
  }

  function renderHotTab() {
    if (!data.hot.items.length && !data.hot.text) {
      return renderEmptyBanner();
    }
    if (data.hot.items.length) {
      return el('div', {}, data.hot.items.map((item) =>
        el('div', { className: 'card' }, [
          el('div', { className: 'card-head' }, [
            el('span', { className: 'code-id', textContent: item.id }),
            el('span', { className: 'pill', textContent: '范围: ' + item.scope }),
            item.refs?.length ? el('span', { className: 'pill', textContent: '关联: ' + item.refs.join(', ') }) : null,
          ]),
          el('pre', { className: 'pre', textContent: item.body }),
        ])
      ));
    }
    return el('div', { className: 'panel' }, el('pre', { className: 'pre', textContent: data.hot.text }));
  }

  function renderNowTab() {
    if (!data.now.items.length) {
      return el('div', { className: 'panel empty' }, [
        el('strong', { textContent: '近况板目前是空的' }),
        el('div', { textContent: '适合放这几周在忙的事（带到期提醒，防止过期记忆干扰以后的对话）。' }),
      ]);
    }
    return el('div', {}, data.now.items.map((item) =>
      el('div', { className: 'card' }, [
        el('div', { className: 'card-head' }, [
          el('span', { className: 'code-id', textContent: item.id }),
          item.expired
            ? el('span', { className: 'pill err', textContent: '已到期 (' + item.reviewBy + ')' })
            : el('span', { className: 'pill ok', textContent: item.reviewBy ? '复核日: ' + item.reviewBy : '进行中' }),
          item.refs?.length ? el('span', { className: 'pill', textContent: '关联: ' + item.refs.join(', ') }) : null,
        ]),
        el('pre', { className: 'pre', textContent: item.body }),
      ])
    ));
  }

  function buildCardNodes(cards) {
    return cards.length
      ? el('div', { id: 'cards-list' }, cards.map((c) =>
          el('div', { className: 'card' }, [
            el('div', { className: 'card-head' }, [
              el('span', { className: 'code-id', textContent: c.id }),
              el('span', { className: 'card-title', textContent: c.title }),
              c.supersededBy ? el('span', { className: 'pill warn', textContent: '已被 ' + c.supersededBy + ' 替代' }) : null,
              c.client ? el('span', { className: 'pill', textContent: c.client }) : null,
            ]),
            el('pre', { className: 'pre', textContent: c.body }),
          ])
        ))
      : el('div', { id: 'cards-list', className: 'panel empty' }, el('div', { textContent: searchQ ? '没有匹配的事件卡。' : '还没有事件卡。' }));
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
  }

  function renderCardsTab() {
    const filterCards = () => {
      const terms = searchQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
      return (data.cards || []).filter((c) => {
        if (!EMBEDDED || !terms.length) return true;
        const hay = (c.id + ' ' + c.title + ' ' + (c.tags || []).join(' ') + ' ' + c.body).toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
    };
    const runSearch = () => {
      if (EMBEDDED) {
        if (mcpAppReady) refresh({ useQuery: Boolean(searchQ.trim()) });
        else {
          const oldList = document.getElementById('cards-list');
          if (oldList && oldList.parentNode) oldList.parentNode.replaceChild(buildCardNodes(filterCards()), oldList);
        }
      } else {
        refresh();
      }
    };
    return el('div', {}, [
      el('div', { className: 'search-row' }, [
        el('input', {
          className: 'input',
          type: 'search',
          placeholder: '按关键词（支持空格多词）、标签或卡号检索事件卡…',
          value: searchQ,
          onInput: (e) => {
            searchQ = e.target.value;
            if (EMBEDDED) {
              const oldList = document.getElementById('cards-list');
              if (oldList && oldList.parentNode) oldList.parentNode.replaceChild(buildCardNodes(filterCards()), oldList);
            }
          },
          onSearch: (e) => {
            searchQ = e.target.value;
            if (!searchQ.trim()) runSearch();
          },
          onKeydown: (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              runSearch();
            }
          },
        }),
        (!EMBEDDED || mcpAppReady) ? el('button', { className: 'btn', textContent: '搜索', onClick: runSearch }) : null,
      ]),
      buildCardNodes(filterCards()),
    ]);
  }

  function renderCandidatesTab() {
    const pending = data.candidates?.pending || [];
    const history = data.candidates?.history || [];
    return el('div', {}, [
      el('div', { className: 'panel' }, [
        pending.length
          ? el('table', {}, [
              el('thead', {}, el('tr', {}, ['编号', '日期', '观察到什么', '建议层', '状态'].map((h) => el('th', { textContent: h })))),
              el('tbody', {}, pending.map((r) =>
                el('tr', {}, [
                  el('td', { className: 'code-id', textContent: r.id }),
                  el('td', { textContent: r.date }),
                  el('td', { textContent: r.observation }),
                  el('td', { textContent: r.targetLayer || 'EVENTS' }),
                  el('td', {}, el('span', { className: 'pill ' + (r.isStale ? 'warn' : ''), textContent: r.isStale ? '超期待确认(' + r.ageDays + '天)' : r.status })),
                ])
              )),
            ])
          : el('div', { className: 'empty' }, el('div', { textContent: '候选区是空的，没有待你点头的提议。' })),
      ]),
      history.length
        ? el('details', {}, [
            el('summary', { textContent: '已裁决历史（' + history.length + ' 条）' }),
            el('div', { className: 'panel', style: 'margin-top:8px;' }, el('table', {}, [
              el('thead', {}, el('tr', {}, ['编号', '日期', '内容', '结果'].map((h) => el('th', { textContent: h })))),
              el('tbody', {}, history.map((r) =>
                el('tr', {}, [
                  el('td', { className: 'code-id', textContent: r.id }),
                  el('td', { textContent: r.date }),
                  el('td', { textContent: r.observation }),
                  el('td', { textContent: r.status }),
                ])
              )),
            ])),
          ])
        : null,
    ]);
  }

  function renderAuditTab() {
    const audit = data.audit || { ok: true, errors: [], warnings: [] };
    const injectRows = data.logs?.inject || [];
    const auditRows = data.logs?.audit || [];
    const archive = data.archive || { totalFiles: 0, totalBytes: 0, groups: [] };
    const handoffText = data.handoff?.text ? String(data.handoff.text).trim() : '';
    return el('div', {}, [
      el('div', { className: 'panel' }, [
        el('div', { className: 'card-head' }, [
          el('span', { className: 'card-title', textContent: '健康巡检' }),
          el('span', { className: 'pill ' + (audit.errors.length ? 'err' : audit.warnings.length ? 'warn' : 'ok'), textContent: audit.errors.length ? '有错误' : audit.warnings.length ? '有提醒' : '一切正常' }),
        ]),
        audit.errors.length ? el('ul', {}, audit.errors.map((e) => el('li', { textContent: '错误：' + e }))) : null,
        audit.warnings.length ? el('ul', {}, audit.warnings.map((w) => el('li', { textContent: '提醒：' + w }))) : null,
        !audit.errors.length && !audit.warnings.length ? el('div', { style: 'margin-top:6px;color:var(--mc-muted);', textContent: '便签字数、指针引用和候选状态全部正常。' }) : null,
      ]),
      archive.totalFiles > 0
        ? el('div', { className: 'panel', style: 'margin-top:10px;' }, [
            el('div', { className: 'card-head' }, [
              el('span', { className: 'card-title', textContent: '已归档历史库（archive/）' }),
              el('span', { className: 'pill ok', textContent: archive.totalFiles + ' 份 · ' + formatBytes(archive.totalBytes) }),
            ]),
            el('table', {}, [
              el('thead', {}, el('tr', {}, ['分类', '文件数', '体积'].map((h) => el('th', { textContent: h })))),
              el('tbody', {}, (archive.groups || []).map((g) =>
                el('tr', {}, [
                  el('td', { textContent: g.label || g.name }),
                  el('td', { textContent: String(g.files) + ' 份' }),
                  el('td', { textContent: formatBytes(g.bytes) }),
                ])
              )),
            ]),
          ])
        : null,
      handoffText
        ? el('details', {}, [
            el('summary', { textContent: '当前项目交接卡（' + (data.handoff?.path || 'S0_HANDOFF.md') + '）' }),
            el('div', { className: 'panel', style: 'margin-top:8px;' }, el('pre', { className: 'pre', textContent: handoffText })),
          ])
        : null,
      el('details', { open: true }, [
        el('summary', { textContent: '最近注入记录（' + injectRows.length + ' 条）' }),
        el('div', { className: 'panel', style: 'margin-top:8px;' }, injectRows.length
          ? el('table', {}, [
              el('thead', {}, el('tr', {}, ['时间', '客户端', '可见范围', '字节'].map((h) => el('th', { textContent: h })))),
              el('tbody', {}, injectRows.slice(0, 15).map((r) =>
                el('tr', {}, [
                  el('td', { textContent: String(r.ts || '').replace('T', ' ').slice(0, 19) }),
                  el('td', { textContent: r.client || '-' }),
                  el('td', { textContent: Array.isArray(r.scopes) ? r.scopes.join(', ') : '-' }),
                  el('td', { textContent: r.bytes != null ? String(r.bytes) : '-' }),
                ])
              )),
            ])
          : el('div', { className: 'empty', textContent: '还没有注入记录（空记忆柜默认静默）。' })),
      ]),
      auditRows.length
        ? el('details', {}, [
            el('summary', { textContent: '最近记忆变更流水（' + auditRows.length + ' 条）' }),
            el('div', { className: 'panel', style: 'margin-top:8px;' }, el('table', {}, [
              el('thead', {}, el('tr', {}, ['时间', '动作', '细节'].map((h) => el('th', { textContent: h })))),
              el('tbody', {}, auditRows.slice(0, 20).map((r) =>
                el('tr', {}, [
                  el('td', { textContent: String(r.ts || '').replace('T', ' ').slice(0, 19) }),
                  el('td', { textContent: r.action || '-' }),
                  el('td', { textContent: r.cardId || r.candidateId || '-' }),
                ])
              )),
            ])),
          ])
        : null,
    ]);
  }

  function render() {
    const app = document.getElementById('app');
    app.innerHTML = '';

    const audit = data?.audit || { errors: [], warnings: [] };
    const statusClass = audit.errors?.length ? 'err' : audit.warnings?.length ? 'warn' : 'ok';
    const statusText = audit.errors?.length ? '需处理 ' + audit.errors.length : audit.warnings?.length ? '提醒 ' + audit.warnings.length : '正常';

    app.appendChild(el('header', { className: 'topbar' }, [
      el('h1', { className: 'title', textContent: '记忆柜' }),
      el('span', { className: 'pill', textContent: '只读' }),
      el('span', { className: 'pill ' + statusClass, textContent: statusText }),
      el('span', { className: 'spacer' }),
      el('button', {
        className: 'btn',
        textContent: '明暗',
        onClick: () => {
          const cur = document.documentElement.getAttribute('data-theme');
          setTheme(cur === 'dark' ? 'light' : 'dark');
        },
      }),
      (!EMBEDDED || mcpAppReady) ? el('button', { className: 'btn', textContent: loading ? '刷新中…' : '刷新', disabled: loading, onClick: () => refresh() }) : null,
    ]));

    if (data) {
      const tierMap = { conservative: '1 档（保守试用）', 'semi-auto': '2 档（半自动）', auto: '3 档（全自动）' };
      const archFiles = data.archive?.totalFiles || 0;
      app.appendChild(el('div', { className: 'meta-line' }, [
        el('span', { textContent: '目录：' + (data.root || '-') }),
        el('span', { textContent: '权限：' + (tierMap[data.autonomy] || data.autonomy || '-') }),
        archFiles > 0 ? el('span', { textContent: '归档库：' + archFiles + ' 份（' + formatBytes(data.archive.totalBytes) + '）' }) : null,
      ]));
    }

    if (errMsg) {
      app.appendChild(el('div', { className: 'panel', style: 'margin-top:12px;color:var(--mc-err);', textContent: errMsg }));
    }

    if (!data) {
      app.appendChild(el('div', { className: 'panel empty', style: 'margin-top:14px;', textContent: loading ? '读取中…' : '等待数据加载' }));
      return;
    }

    app.appendChild(el('section', { className: 'kpis' }, [
      el('div', { className: 'kpi' }, [
        el('div', { className: 'kpi-label', textContent: '便签' }),
        el('div', { className: 'kpi-val', textContent: (data.hot?.entries ?? 0) + ' 条' }),
        el('div', { className: 'kpi-sub', textContent: (data.hot?.chars ?? 0) + '/' + (data.hot?.limit ?? 3000) + ' 字' }),
      ]),
      el('div', { className: 'kpi' }, [
        el('div', { className: 'kpi-label', textContent: '近况' }),
        el('div', { className: 'kpi-val', textContent: String(data.now?.activeCount ?? 0) }),
        el('div', { className: 'kpi-sub', textContent: data.now?.expiredCount ? data.now.expiredCount + ' 条到期' : '均在有效期内' }),
      ]),
      el('div', { className: 'kpi' }, [
        el('div', { className: 'kpi-label', textContent: '事件卡' }),
        el('div', { className: 'kpi-val', textContent: String(data.totalCards ?? 0) }),
        el('div', { className: 'kpi-sub', textContent: 'EVENTS.md' }),
      ]),
      el('div', { className: 'kpi' }, [
        el('div', { className: 'kpi-label', textContent: '待裁决' }),
        el('div', { className: 'kpi-val', textContent: String(data.candidates?.pending?.length ?? 0) }),
        el('div', { className: 'kpi-sub', textContent: data.candidates?.staleCount ? data.candidates.staleCount + ' 条超 7 天' : '等待你点头' }),
      ]),
    ]));

    const tabDefs = [
      ['hot', '便签'],
      ['now', '近况'],
      ['cards', '事件卡'],
      ['pending', '候选'],
      ['audit', '审计与记录'],
    ];
    app.appendChild(el('nav', { className: 'tabs' }, tabDefs.map(([id, label]) =>
      el('button', {
        className: 'tab' + (activeTab === id ? ' active' : ''),
        textContent: label,
        onClick: () => { activeTab = id; render(); },
      })
    )));

    const body = activeTab === 'hot' ? renderHotTab()
      : activeTab === 'now' ? renderNowTab()
      : activeTab === 'cards' ? renderCardsTab()
      : activeTab === 'pending' ? renderCandidatesTab()
      : renderAuditTab();

    app.appendChild(el('section', { className: 'content' }, body));
  }

  render();
  if (EMBEDDED) connectMcpApp();
  else if (!data) refresh();
})();
</script>
</body>
</html>`;
}
