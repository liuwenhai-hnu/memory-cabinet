# packages/mcp-server — 零依赖 MCP 服务与 Codex 面板入口

本目录提供标准的 **stdio JSON-RPC 2.0** MCP 服务端（`index.mjs`），让 **Antigravity**、**OpenAI Codex** 及任意支持 MCP 协议的客户端调用同一套记忆能力。

---

## 协议与稳定性保障

- **兼容协议版本**：`2025-11-25`（默认首选，适配 Codex Desktop MCP Apps）、`2025-06-18`、`2025-03-26`、`2024-11-05`；
- **标准方法**：`initialize`、`ping`、`tools/list`、`tools/call`、`resources/list`、`resources/templates/list`、`resources/read`；
- **保持通信通道干净**：stdio 模式的 MCP 全靠标准输出（`stdout`）传协议消息，所以程序不会往 `stdout` 打任何调试杂字；遇到格式坏掉的 JSON 请求会直接返回 `-32700` 错误码，不会把服务弄崩。

---

## 暴露的 12 个工具

| 类别 | 工具名 | 权限与安全特点 |
| :--- | :--- | :--- |
| **只读读取** | `memory_boot`、`memory_brief`、`memory_read_card`、`memory_audit`、`memory_open_panel` | 全只读；`memory_brief` 支持 `deep`（翻查 `archive/`）与默认关闭的 `includePrivate` |
| **候选流转** | `memory_propose`、`memory_promote`、`memory_reject` | `memory_propose` 自动拦截重复与已驳回条目；`memory_promote` 按 `config.json` 权限检查确认状态 |
| **正式变更** | `memory_record`、`memory_supersede`、`memory_forget`、`memory_archive_now` | `forget` 与 `supersede` 强制校验 `confirmedByUser: true` |

### 入参白名单与防注入
`handleToolCall` 对所有写入工具只提取白名单里允许的字段，**禁止透传未声明的内部参数**（如 `nowDate`），并配合 `core` 校验 `hotId` / `nowId` 格式、过滤多余换行符，防止有人或模型构造假冒的 Markdown 卡片标题。

---

## 只读面板资源（MCP Apps）

`memory_open_panel` 同时兼容普通 MCP 客户端和 **OpenAI Codex Desktop** 左侧栏入口：
- **明确标为只读**：`annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }`；
- **全局侧栏入口与图标**：`_meta['openai/ui'] = { entrypoints: [{ type: 'global' }] }`，自带亮/暗双色 20×20 SVG 图标；
- **防旧缓存地址**：资源 URI 带上前端模板的 12 位内容哈希 `ui://memory-cabinet/panel-<12位哈希>.html`（同时保留 `ui://memory-cabinet/panel.html` 别名兼容），MIME 类型为 `text/html;profile=mcp-app`，这样前端面板每次改完代码后客户端都会拉取最新版，不会卡在旧缓存上。

---

## 本地直接调试

```bash
# 通过统一脚本或 CLI 直接启动 stdio MCP 服务
npm run mcp
# 或
node packages/core/cli.mjs mcp
```
