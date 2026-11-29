## 个人跨端记忆柜（Memory Cabinet）

- **按需回忆，不靠臆测**：新对话开局或涉及用户过往偏好、近况、长期目标或历史决定时，先调用 `memory_cabinet` MCP 的 `memory_boot`（`client: "codex"`）或 `memory_brief`（核心卡片无命中时会自动检索已同步的跨端对话原文）→ `memory_read_card` 按需核实（未连 MCP 时可跑 `node ~/.memory-cabinet/runtime/cli.mjs boot --client codex`）；查不到就如实说明，不凭空编造。
- **主动记下观察，未同意先写候选**：对话中出现新的重要决定、阶段进展、明确偏好或近况变化时，**主动顺手调用 `memory_propose`（`client: "codex"`）记入 `CANDIDATES.md` 候选区**并在合适时机轻声确认；默认保守档下未获本人同意不擅改 `HOT.md` 或 `EVENTS.md`（若本人开启半自动/全自动档，则按配置执行）。
- **明确授权才写/改/忘**：用户亲口说「记住这个」时调用 `memory_record`（`explicitUserRequest: true`）；确认晋升候选走 `memory_promote`；修正旧认知或彻底忘掉某件事走 `memory_supersede` / `memory_forget`（`confirmedByUser: true`）。
- **只读查看与隐私红线**：查看全貌或巡检可用 `memory_open_panel` / `memory_audit`；严禁把 `~/.memory-cabinet/` 中的个人隐私内容写入任何公开代码仓库。
