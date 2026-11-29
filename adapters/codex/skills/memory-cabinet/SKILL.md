---
name: memory-cabinet
description: 跨端个人记忆柜：在新对话开局按需读取个人偏好与近况，检索历史事件卡，并按用户确认原则维护 CANDIDATES/EVENTS/HOT/NOW。
---

# 记忆柜（Codex 适配版）

Codex 与 Antigravity、DSH 共用你本机的同一套本地记忆柜（默认位于 `~/.memory-cabinet/`，支持环境变量 `MEMORY_CABINET_HOME`）。
当用户询问「记忆柜是什么 / 怎么运作 / 有哪些层和工具」时，优先读取 `~/.memory-cabinet/README.md` 获取完整系统说明书。

## 调用优先级
1. **已连接 `memory_cabinet` MCP 服务时（推荐）**：直接调用 MCP 工具：
   - 开局/了解背景：`memory_boot`（`client: "codex"`）
   - 查旧事与跨端对话：`memory_brief`（卡片无命中时自动搜同步的跨端对话记录） → 命中卡片再 `memory_read_card`，命中对话原文再 `memory_read_conversation`
   - 提议待确认观察：`memory_propose`（`client: "codex"`）
   - 用户点头后写入或直接说「记住这个」：`memory_promote` / `memory_record`
   - 迭代或彻底遗忘：`memory_supersede` / `memory_forget`
   - 查看只读面板或健康检查：`memory_open_panel` / `memory_audit`
2. **未连 MCP 时兜底命令**：
   - `node ~/.memory-cabinet/runtime/cli.mjs boot --client codex`
   - `node ~/.memory-cabinet/runtime/cli.mjs brief "<关键词>"`
   - `node ~/.memory-cabinet/runtime/cli.mjs audit`

## 写入红线
- 默认遵守第 1 档保守原则：没有用户明确说「记住这个」或点头同意前，**只写候选区（`CANDIDATES.md`）**，不擅自改写 `HOT.md` 或 `EVENTS.md`。
- 不把玩笑、短期情绪或代码里能直接搜到的项目细节写进个人记忆柜。
- 严禁把 `~/.memory-cabinet/` 的个人记忆提交到任何代码仓库。
