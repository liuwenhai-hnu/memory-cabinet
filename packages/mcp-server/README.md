# packages/mcp-server — 零依赖 MCP 服务与 Codex MCP Apps 适配器

本目录提供标准 **stdio JSON-RPC 2.0** 的 MCP 服务端（`index.mjs`），供 **Antigravity**、**OpenAI Codex** 及任意兼容 MCP 协议的客户端调用。

---

## 协议与能力支持

- **兼容协议版本**：`2025-11-25`（默认首选，适配 Codex Desktop MCP Apps）、`2025-06-18`、`2025-03-26`、`2024-11-05`；
- **标准方法**：`initialize`、`ping`、`tools/list`、`tools/call`、`resources/list`、`resources/templates/list`、`resources/read`；
- **严格 stdout 纯净性**：除 JSON-RPC 响应行外不往 `stdout` 打印任何调试字符；畸形 JSON 行返回 `-32700` 错误码而不崩溃。

---

## 暴露的 12 个工具

| 类别 | 工具名 | 权限与安全特点 |
| :--- | :--- | :--- |
| **只读读取** | `memory_boot`、`memory_brief`、`memory_read_card`、`memory_audit`、`memory_open_panel` | 全只读；`memory_brief` 支持 `deep` 与默认关闭的 `includePrivate` |
| **候选流转** | `memory_propose`、`memory_promote`、`memory_reject` | `memory_propose` 自动防重；`memory_promote` 按 `config.json` 自主权校验确认状态 |
| **正式变更** | `memory_record`、`memory_supersede`、`memory_forget`、`memory_archive_now` | `forget` 与 `supersede` 强制校验 `confirmedByUser: true` |

### 入参白名单与防注入
`handleToolCall` 对所有写工具执行严格字段白名单提取，**禁止透传未声明的内部参数**（如 `nowDate`），并配合 `core` 校验 `hotId` / `nowId` 格式与过滤多行换行符，防止恶意构造伪 Markdown 卡片头。

---

## 只读面板资源（MCP Apps）

`memory_open_panel` 同时支持传统 MCP 客户端与 **OpenAI Codex Desktop** 原生侧栏入口：
- **只读注解**：`annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }`；
- **全局侧栏声明**：`_meta['openai/ui'] = { entrypoints: [{ type: 'global' }] }`，并内置亮/暗双色 20×20 SVG 图标；
- **内容哈希防缓存 URI**：资源 URI 使用 `ui://memory-cabinet/panel-<12位模板哈希>.html`（同时保留 `ui://memory-cabinet/panel.html` 别名兼容），MIME 类型为 `text/html;profile=mcp-app`，确保前端代码升级后客户端不会命中旧缓存。

---

## 本地直接调试

```bash
# 通过统一 CLI 或直接运行启动 stdio MCP 服务
npm run mcp
# 或
node packages/core/cli.mjs mcp
```
