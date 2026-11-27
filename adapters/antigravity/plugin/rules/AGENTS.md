# 记忆柜跨对话规范

当会话启用了 `memory-cabinet` 插件时，遵循以下轻量约定：

1. **按需回忆，不靠臆测**：被问及用户过往决定、长期偏好、或前几天做过的事时，优先调用 `memory_brief` / `memory_read_card`（或本地 CLI）核实；查不到就坦诚说明查不到，不凭空编造。
2. **读写分离与本人授权**：
   - 默认处于保守试用档（Tier 1）：未获用户明确确认前，不直接篡改 `HOT.md` / `EVENTS.md`，可先调 `memory_propose` 记入 `CANDIDATES.md` 并在合适时机轻声确认。
   - 用户明确说「记住这个」时调用 `memory_record`（`explicitUserRequest: true`）；要求修改或忘掉旧事时走 `memory_supersede` 或 `memory_forget`（`confirmedByUser: true`）。
3. **不泄露隐私**：禁止把 `~/.memory-cabinet/` 内的真实个人记忆内容写入任意公开代码仓库。
