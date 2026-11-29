---
name: memory-cabinet
description: 当用户要求接续旧任务、记住偏好与决定、纠正或忘记旧事实，或回答前需要检索用户长期背景与近况时使用。
---

# 记忆柜（Antigravity 使用指引）

## 可用工具与降级路径
- **首选 MCP 工具**：`memory_boot`、`memory_brief`、`memory_read_card`、`memory_read_conversation`、`memory_propose`、`memory_promote`、`memory_reject`、`memory_record`、`memory_forget`、`memory_supersede`、`memory_audit`、`memory_open_panel`。
- **兜底命令**（若当前会话未启用 MCP）：`node ~/.memory-cabinet/runtime/cli.mjs <命令>`。
- **右侧只读面板**：当用户想可视化检查便签、候选区或巡检结果，且 `memory-cabinet/panel` sidecar 已运行时，可提供一键链接 `[记忆柜](sidecar://memory-cabinet/panel/)`；不要在用户刚关闭面板后重复刷出。
- **架构与用法说明**：当用户询问「记忆柜是什么 / 怎么运作 / 有哪些层与工具」时，优先读取 `~/.memory-cabinet/README.md` 获取完整系统说明。

## 核心纪律
1. **主动提炼与保守写入**：对话中出现新决定、重要进展、明确偏好或近期状态时主动提炼写进 `CANDIDATES.md`（调 `memory_propose`），完整问答原文会由 `Stop` 钩子自动保留在 `archive/conversations/`；没有用户明确同意或开启相应权限前，不擅改 `HOT.md` 或 `EVENTS.md`。
2. **明确要求或点头后再晋升**：`memory_promote`、`memory_forget`、`memory_supersede` 必须真实拿到用户确认后再传 `confirmedByUser: true`。
3. **只查真正需要的一层**：先用 `memory_brief` 定位卡号和摘要（卡片无命中时会自动检索已同步的跨端对话原文），相关才用 `memory_read_card` 或 `memory_read_conversation` 读全文；子代理默认只注入 `["all", "critical"]` 范围的便签。
4. **删卡即真忘**：用户要求忘掉某件事时调 `memory_forget`，它会自动联动清理 `HOT.md` / `NOW.md` 里对应的便签引用。
