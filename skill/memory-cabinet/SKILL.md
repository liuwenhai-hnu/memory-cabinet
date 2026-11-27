---
name: memory-cabinet
description: 当用户要求接续旧任务、记住进度/决定、纠正旧事实、忘记某件事，或开口前需要确认用户长期偏好与近期动态时使用。不负责普通闲聊。
---

# 记忆柜（跨端个人记忆协议）

本 Skill 支持两种调用方式，按当前环境自动选择：
1. **已接入 MCP 工具（优先，最顺手）**：直接调用 `memory_boot`、`memory_brief`、`memory_read_card`、`memory_propose`、`memory_promote`、`memory_reject`、`memory_record`、`memory_forget`、`memory_supersede`、`memory_audit`。
2. **仅使用本地脚本（无 MCP 环境通用）**：运行 `node ~/.memory-cabinet/runtime/cli.mjs <子命令>`（或在仓库内用 `node packages/core/cli.mjs` / `node skill/memory-cabinet/scripts/memory_brief.mjs`）。
3. **本机系统说明**：当用户询问「记忆柜是什么 / 怎么运作 / 如何配置」时，优先读取 `~/.memory-cabinet/README.md`。

---

## 开口之前（按需检索，不盲猜）

1. 当需要了解用户的长期习惯、近期动态（`NOW.md`）或当前项目交接（`S0_HANDOFF.md`）时，若对话开局尚未注入便签，先调 `memory_boot`（主对话传 `scopes: ["all","main","critical"]`；子代理或外部群/微信通道仅传 `["all","critical"]`）。
2. 遇到具体历史背景、旧决定、旧复盘，先调 `memory_brief`（或 `memory_brief.mjs "<关键词>" --brief`）拿卡号和命中摘要，真的相关再调 `memory_read_card` 展开完整事件卡；捞不到就直说捞不到，**禁止编造**。

---

## 写入与更新规矩（三档自主权 · 默认保守试用）

- **第 1 档（`conservative`，默认）**：
  - 发现值得长期记住的偏好、身份/关系变化或重要决定 → 先调 `memory_propose` 写进 `CANDIDATES.md`（不碰正式记忆），简短问用户是否点头；
  - 只有用户明确说「记住这个」或点头同意时 → 调 `memory_record`（带 `explicitUserRequest: true`）或 `memory_promote`（带 `confirmedByUser: true`）。
- **第 2 档（`semi-auto`）** / **第 3 档（`auto`）**：按 `config.json` 放权程度自动执行，但修改长期便签仍建议审慎；所有写入均记入审计流水。
- **绝对不要记**：一次性情绪、当天状态、玩笑玩梗、模型自己的猜测、或代码文件里直接查得到的事实。

## 迭代与彻底遗忘

- **改变主意 / 观点更新**（想留历史演变轨迹）：调 `memory_supersede`（`confirmedByUser: true`），旧卡标为「已被替代」，新卡接管并更新便签。
- **要求忘记 / 删除**：调 `memory_forget`（`confirmedByUser: true`），系统会同时删掉事件卡并自动清理 `HOT.md` / `NOW.md` 里引用它的便签，确保真正忘干净。
- **超期与到期处理**：看到 `CANDIDATES.md` 超 7 天未裁决或 `NOW.md` 已到期时，温和提醒用户点头确认、驳回或归档，不自行擅删。

---

## 五层结构速览

| 层 | 文件 | 职责 |
|---|---|---|
| 便签 | `HOT.md` | 长期稳定偏好与卡号指针（每条带 `all/main/critical` 范围） |
| 近况板 | `NOW.md` | 这几周在忙的短期动态（带 `review_by: YYYY-MM-DD` 保质期） |
| 事件卡 | `EVENTS.md` | 事实权威来源（带时间、出处、来源端、标签、状态） |
| 候选区 | `CANDIDATES.md` | 未点头观察的缓冲池（驳回记录也会留下，防重复提议） |
| 项目交接 | `S0_HANDOFF.md` | 放在具体项目 `.memory/` 或 `memory/` 下，跟项目走，不污染全局记忆 |
