# 记忆柜跨对话规范

当会话启用了 `memory-cabinet` 插件时，遵循以下轻量约定：

1. **按需回忆，不靠臆测**：被问及用户过往决定、长期偏好、或前几天做过的事时，优先调用 `memory_brief` / `memory_read_card`（或本地 CLI）核实；查不到就坦诚说明查不到，不凭空编造。
2. **主动提炼 + 读写分离授权**：
   - 日常完整问答原文会由 `Stop` 钩子自动保留在 `archive/conversations/`；对话中一旦出现新的重要决定、里程碑进展、明确偏好或阶段近况，**不等用户催促，主动顺手提炼调用 `memory_propose` 记入 `CANDIDATES.md`**（若用户已切换半自动/全自动档或明确点头，则直接记入事件卡/近况），并在合适时机轻声确认。
   - 用户明确说「记住这个」时调用 `memory_record`（`explicitUserRequest: true`）；要求修改或忘掉旧事时走 `memory_supersede` 或 `memory_forget`（`confirmedByUser: true`）。
3. **不泄露隐私**：禁止把 `~/.memory-cabinet/` 内的真实个人记忆内容写入任意公开代码仓库。
