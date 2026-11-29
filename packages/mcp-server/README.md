# packages/mcp-server — 零依赖 MCP 服务与桌面侧栏面板

本目录提供标准的 **stdio JSON-RPC 2.0** MCP 服务端（`index.mjs`），让 **Antigravity**、**OpenAI Codex**、**Claude Desktop**、**Cursor** 等客户端调用同一套个人记忆能力。

---

## 协议与通信保证

- **兼容协议版本**：`2025-11-25`（默认首选，适配 Codex Desktop MCP Apps）、`2025-06-18`、`2025-03-26`、`2024-11-05`；
- **标准方法**：`initialize`、`ping`、`tools/list`、`tools/call`、`resources/list`、`resources/templates/list`、`resources/read`；
- **保持通信通道干净**：stdio 模式下绝不往 `stdout` 打印调试杂字；遇到格式坏掉的 JSON 请求返回 `-32700` 错误码而不崩溃。

---

## 暴露的 13 个工具

| 类别 | 工具名 | 权限与安全特点 |
| :--- | :--- | :--- |
| **只读读取** | `memory_boot`、`memory_brief`、`memory_read_card`、`memory_read_conversation`、`memory_audit`、`memory_open_panel` | 全只读；`memory_brief` 支持 `scopes`、`deep` 与默认关闭的 `includePrivate`；`memory_read_conversation` 仅读已同步对话行范围 |
| **候选流转** | `memory_propose`、`memory_promote`、`memory_reject` | `memory_propose` 自动拦截重复与已驳回条目；`memory_promote` 按 `config.json` 档位校验确认状态 |
| **正式变更** | `memory_record`、`memory_supersede`、`memory_forget`、`memory_archive_now` | `forget` 与 `supersede` 强制校验 `confirmedByUser: true` |

所有写工具只接收白名单参数，屏蔽未声明的内部字段，并校验编号格式与换行注入。

---

## 只读面板资源（MCP Apps）

`memory_open_panel` 同时兼容标准 MCP 客户端与 **OpenAI Codex Desktop** 左侧栏全球入口（声明只读注解、`text/html;profile=mcp-app` 以及防缓存内容哈希 URI；具体沙箱握手细节见 [docs/architecture.md](../../docs/architecture.md)）。

## 本地直接调试

```bash
npm run mcp
# 或
node packages/core/cli.mjs mcp
```
