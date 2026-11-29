# 记忆柜 / Memory Cabinet (v1.0)

> **Own the state, rent the intelligence.**  
> 一个放在你电脑里的跨 AI 个人记忆文件夹：只靠系统自带的 Node.js 和纯本地 Markdown 文件工作，让 **Antigravity、Codex、DSH** 共用同一套个人偏好和历史。每次只把最精简的那几条带给 AI，写长期记忆必须先征得你同意，删掉一件事能把各处引用一起清干净，还配了只读查看面板。

- 新手 5 分钟极速上手：[先看这个.md](./先看这个.md)
- 开源协议：[MIT License](./LICENSE)
- 运行环境：仅需 **Node.js 18+**（零 `npm install`，零外部依赖）

---

## English Overview

**Memory Cabinet** is a zero-dependency, human-auditable personal memory system built on plain local Markdown files and Node.js built-ins. Instead of locking your context inside a single AI vendor's cloud or dumping noisy vector hits into every prompt, it maintains a structured 5-layer local vault (`~/.memory-cabinet/`) shared seamlessly across **Antigravity**, **OpenAI Codex** (including native Codex Desktop left-sidebar MCP App support), and **DeepSeek Harness (DSH)** via **MCP**, **Skills**, **Lifecycle Hooks**, and **Read-Only UI Panels**.

Key traits:
- **Human-approved writes**: Conservative Tier-1 permission by default — AI proposes into `CANDIDATES.md`, and only writes permanent memory when you approve or explicitly say "remember this".
- **Clean deletion & history tracking**: `forget` removes a memory across cards and hot notes together without leaving stale references behind; `supersede` preserves how your thinking evolved over time.
- **Strictly read-only UI**: Local web UI (`127.0.0.1`), Antigravity right-sidecar, and Codex MCP App panel accept `GET`/`HEAD` only (`405` on all write verbs) and never mutate vault files.
- **Fast deep recall with privacy isolation**: Keep lightweight hot notes (`~300–800 tokens`) in active context while archiving tens of megabytes of `.md`/`.txt`/`.jsonl` history under `archive/` at zero idle token cost — with sensitive files (`PRIVATE.md`, `MEDS.md`) excluded by default.

---

## 目录

1. [为什么做《记忆柜》？](#为什么做记忆柜)
2. [整体架构与跨端协同](#整体架构与跨端协同)
3. [五层记忆模型详解](#五层记忆模型详解)
4. [三档写入权限与配置](#三档写入权限与配置)
5. [快速开始与三端接入指南](#快速开始与三端接入指南)
6. [12 个 MCP 工具速查表](#12-个-mcp-工具速查表)
7. [CLI 命令行速查表](#cli-命令行速查表)
8. [只读面板与安全设计](#只读面板与安全设计)
9. [Token 开销与性能参考](#token-开销与性能参考)
10. [目录结构与自动化测试](#目录结构与自动化测试)
11. [常见问题（FAQ）](#常见问题faq)

---

## 为什么做《记忆柜》？

市面上多数 AI 记忆方案，一上来就让 AI 在后台偷偷自动提取、塞进你看不见的云端数据库。用上两周后，常见四个头疼问题：
1. **越用越杂**：随口开的玩笑、一次性的报错和早就不作数的旧计划，全被塞进每轮对话，AI 反而越来越糊涂；
2. **删不干净**：明明跟 AI 说过“忘掉这件事”，换个新对话它又从某个旧摘要或副本里冒出来；
3. **换工具就清零**：你在工具 A 里攒了半年的偏好和决定，切去工具 B 一切从头再来；
4. **公私串台**：把主对话里私人的背景和规划，不小心漏给了外部聊天机器人（QQ / 微信）或子代理。

《记忆柜》换了个做法：**把“记什么、怎么改、怎么删”的决定权交回你自己手里**。

| 对比维度 | 传统云端黑盒记忆 | 记忆柜（Memory Cabinet） |
| :--- | :--- | :--- |
| **存放在哪** | 存在厂商云端数据库里，你看不见里面到底记了啥 | **存在你电脑本地的普通文本文件里**，随时能直接打开查看 |
| **怎么写入** | AI 在后台偷偷自己记，容易混进废话或猜错的话 | **默认先放进草稿区，你点头同意后才正式保存**（也可按需放宽成自动） |
| **怎么删改** | 让 AI“忘掉”却删不干净，换个对话又冒出来；改主意会直接盖掉旧记录 | **说“忘掉”就会把各处记录一起清干净；改主意时会留着旧记录做对照，方便回看前因后果** |
| **换工具用** | 绑死在单个软件里，换个 AI 就得从头再来 | **多个 AI 共用同一份本地文件**，Antigravity、Codex、DSH 随时同步 |
| **隐私隔离** | 所有记忆全混在一起，容易公私串台 | **可以分开设置“只给自己看”和“外部机器人也能看”**；私密档案平时默认不会被搜出来 |
| **界面安全** | 查看和修改混在一起，手滑点错容易改坏数据 | **提供一个只能看、不能改的本地只读面板**，不用担心误点改坏 |

---

## 整体架构与跨端协同

```text
                       ┌────────────────────────────────────┐
                       │  ~/.memory-cabinet/ (唯一本地记忆库) │
                       │  HOT.md · NOW.md · EVENTS.md       │
                       │  CANDIDATES.md · config.json       │
                       │  archive/ (历史文档 & .jsonl 原文)  │
                       └─────────────────┬──────────────────┘
                                         │ 防冲突锁 (.cabinet.lock) + 临时文件安全替换
                      ┌──────────────────┴──────────────────┐
                      │      packages/core (零依赖引擎)      │
                      │ parser · ops · search · audit · ui  │
                      └──────┬───────────┬───────────┬──────┘
                             │           │           │
          ┌──────────────────▼──┐  ┌─────▼────────┐ ┌▼─────────────────────┐
          │     Antigravity     │  │ OpenAI Codex │ │ DeepSeek Harness(DSH)│
          ├─────────────────────┤  ├──────────────┤ ├──────────────────────┤
          │· 开局自动加载 Hook  │  │· 12 个 MCP 工具│ │· 注入与面板双插件    │
          │· 12 个 MCP 工具     │  │· 桌面端左侧栏 │ │· QQ / 微信范围隔离   │
          │· 右侧栏只读面板     │  │  直接打开面板 │ │                      │
          │· Skill + 协作规范   │  │· Skill + 规则 │ │                      │
          └─────────────────────┘  └──────────────┘ └──────────────────────┘
```

核心原则：**长期记忆跟人走，代码进度跟项目走**。
- 个人偏好、长期方向、历史事件卡和归档原文统一放在用户目录 `~/.memory-cabinet/`（可通过环境变量 `MEMORY_CABINET_HOME` 改路径）；
- 具体代码项目的临时进度交接（`S0_HANDOFF.md`）留在对应项目目录里，不会串进其他项目的对话。

---

## 五层记忆模型详解

### 1. 长期便签：`HOT.md`
每次开新对话时，自动贴在 AI 眼前的几条核心便利贴（默认上限 `3000` 字符）。每条带编号、**可见范围（scope）**和可选的**事件卡编号（`refs:`）**：

```markdown
### U-01｜all｜refs: E-2026-01-01-01
回复默认先给结论再展开，技术选型尽量用大白话说明权衡。

### U-02｜critical｜all
遇到高风险修改或删除操作，必须先讲清影响范围再等确认。

### M-01｜main｜refs: E-2026-01-02-01
仅限主对话可见的个人长期规划与边界提醒（外部通道自动过滤）。
```

- **可见范围说明**：
  - `all`：所有端都能看（主对话和 QQ / 微信等外部通道都可见）；
  - `main`：只有主对话能看（外部通道配置 `["all", "critical"]` 时会自动过滤掉）；
  - `critical`：重要原则，支持单标或双标（如 `critical｜all`）。

### 2. 短期近况：`NOW.md`
专门放“这两周备考 / 某项目冲刺 / 临时出差”这类过阵子就会失效的事，免得短期状态一直赖在长期便签里没人清理。每条必须带一个复核日期 `review_by: YYYY-MM-DD`：

```markdown
### N-01｜review_by: 2026-12-15｜refs: E-2026-11-20-01
这两周重点准备期末考试，日常问答尽量精简直接。
```

- 过了这个日期后，系统会**自动停止把这条近况发给 AI**，并在打开对话和检查时提醒你把它收进档案（`memory_archive_now`）或延后日期。

### 3. 正式事件卡：`EVENTS.md`
这是重要决定和经历的**总账本**（也是查证历史时的唯一准绳）。上面的便签只是几句话浓缩版，遇到有疑问或需要翻前因后果时，一律以事件卡为准：

```markdown
## E-2026-01-01-01｜交流偏好确认
- 时间：2026-01-01 10:00
- 出处：对话明确约定
- 来源端：antigravity
- 标签：沟通, 偏好
- 状态：active
- 事实：偏好先给结论再用大白话解释权衡，重视实测证据。
- 结论指针：U-01
```

为什么普通记忆容易“改完忘旧”或“删不干净”？因为同一条重要结论往往同时记在**总账本（`EVENTS.md`）**里，又摘了一句话贴在**长期便签（`HOT.md`）**上——如果只改一边忘了另一边，要么找不到以前的思路，要么下一次开新对话 AI 还会照着便签把旧事念出来。记忆柜用两条动作管住这件事：
- **改主意了，保留变化记录（`supersede`）**：你改变想法时，旧卡不会删掉，而是标上 `状态：已被 E-... 替代` 留作历史对照（平时搜索默认只看最新有效卡，需要翻旧账时加 `includeSuperseded: true` 就能看全过程）。新卡会自动接管并同步更新对应便签；如果一条便签同时挂着好几张卡、且你没重新写摘要，系统只会把里面的旧编号换成新编号，不会误改整段话。
- **彻底忘掉一件事（`forget`）**：删掉一张事件卡时，系统会顺手把 `HOT.md` 和 `NOW.md` 里挂着它的 `refs:` 引用（以及旧版 DSH 只靠 `结论指针` 单独连着的便签）**一起清干净**，不会只删一半。

### 4. 待确认候选区：`CANDIDATES.md`
相当于 **AI 的记忆草稿箱**，防止 AI 把随口一句玩笑或自己猜错的观察直接变成你的正式记忆：

```markdown
| 编号 | 日期 | 观察到什么 | 来源 | 建议层 | 建议处理 | 状态 |
|---|---|---|---|---|---|---|
| C-2026-11-20-01 | 2026-11-20 | 偏好每周五做一次任务复盘 | 对话观察（codex） | NOW | 待本人确认是否写入 | 待确认 |
```

- **不反复刷屏**：同样的话或你已经拒绝过的提议，AI 再提一次时会自动拦下来并返回旧编号，不会反复打扰你；
- **放久了会提醒**：超过 `candidateStaleDays`（默认 7 天）还没处理的条目，检查时会提醒你决定“批准”或“驳回”；
- **兼容旧格式**：直接兼容旧版 DSH 的 6 列表格、`Q-` 等外部通道前缀，以及 `## 已作废` 4–5 列历史表。

### 5. 历史档案库 `archive/` 与项目交接卡 `S0_HANDOFF.md`
- **`archive/`**：存放专题档案、从旧工具搬过来的原件，以及自动保存的 Antigravity / Codex 完整问答原文（`archive/conversations/`）。这些文件**平时完全不发给 AI，不花半点额度**；只有在需要查旧事时（调用 `memory_brief`，若便签和事件卡里没找到会自动顺手翻查 `archive/conversations/`，加 `deep: true` 可搜全量历史档案），本地程序才会在硬盘里找出命中的那几行和真实行号。另外，`PRIVATE.md` / `MEDS.md` 等敏感文件默认跳过，只有在聊到相关话题且显式传入 `includePrivate: true` 时才会读取。
- **`S0_HANDOFF.md`**（可选）：放在具体代码项目根目录（或 `memory/S0_HANDOFF.md`）。在对应项目里开新对话时，只会自动提取 `## 下一步` 与 `## 卡外说明` 两小段，长篇背景自动跳过。

---

## 三档写入权限与配置

通过 `~/.memory-cabinet/config.json`（或命令行 `set-autonomy`）随时调整 AI 能有多大权限写你的记忆库：

| 档位 | 配置值 | 写进候选区（`memory_propose`） | 写 `EVENTS.md` / `NOW.md` | 改 `HOT.md` 便签 | 删卡 / 替代旧卡（`forget` / `supersede`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1 档（默认）** | `conservative` | 允许 | 需要你明确同意 | 需要你明确同意 | 必须你明确同意 |
| **2 档** | `semi-auto` | 允许 | 自动写入 | 仍需你同意 | 必须你明确同意 |
| **3 档** | `auto` | 允许 | 自动写入 | 自动写入 | 必须你明确同意 |

> 无论选哪一档，**删除记忆（`forget`）和替代旧卡（`supersede`）都必须带上 `confirmedByUser: true` 才会放行**，而且每次写入都会记进 `logs/audit-log.jsonl`，随时可查。

### `config.json` 默认配置

```json
{
  "version": 1,
  "autonomy": "conservative",
  "maxHotChars": 3000,
  "maxNowChars": 800,
  "maxHandoffChars": 700,
  "candidateStaleDays": 7,
  "defaultNowDays": 14
}
```

### 记忆库目录去哪找（按顺序优先）
1. 命令行或工具直接传的参数 `--root <dir>`（或 MCP 工具入参 `root`）
2. 环境变量 `MEMORY_CABINET_HOME`
3. 默认全局目录 `~/.memory-cabinet/`

---

## 快速开始与三端接入指南

### 第 0 步：先用自带的虚构数据零风险试玩

```bash
git clone https://github.com/liuwenhai-hnu/memory-cabinet.git
cd memory-cabinet

# 1. 运行全部 5 组自动化测试（无需 npm install）
npm test

# 2. 用自带的虚构演示数据打开本地只读面板（浏览器打开输出的地址）
MEMORY_CABINET_HOME=./examples/synthetic npm run ui
```

### 第 1 步：一键安装到你的电脑并接上客户端

```bash
# 初始化 ~/.memory-cabinet/、部署独立运行时，并同时接上 Antigravity 与 Codex
node scripts/install.mjs --init-vault --install-runtime --target antigravity,codex
```

常用参数可以按需组合（支持 `--key val` 和 `--key=val` 两种写法）：
- `--init-vault`：创建干净的 `~/.memory-cabinet/`（检测到已有真实数据时绝不会覆盖）；
- `--install-runtime`：把无依赖的运行程序同步到 `~/.memory-cabinet/runtime/`；
- `--target antigravity,codex`：按需安装一个或多个客户端适配（单独装 `codex` 时如果缺 `runtime` 会自动补齐）；
- `--root <dir>`：指定自定义记忆库路径。

### 各客户端接入详情

#### 1. Antigravity（装好就能用全套功能）
安装脚本会把完整插件放到 `~/.gemini/config/plugins/memory-cabinet/`，包含：
- **开局自动读取 + 聊完自动留档**：`hooks/session-start.mjs` 在新对话开始时自动读取符合范围的便签和未过期近况（空房间时 0 输出、也不写多余日志）；`hooks/stop-sync.mjs` 在每轮回复结束后 0 额度增量保存完整问答原文到 `archive/conversations/`；
- **12 个标准 MCP 工具**（`mcp_config.json`）；
- **右侧栏只读面板**（`sidecars/panel/`）：自动拉起本地只读网页并跟随 Antigravity 切换深浅颜色；
- **跨对话规矩与说明书**（`rules/AGENTS.md` + `skills/memory-cabinet/SKILL.md`）。

> 安装后去 Antigravity 插件管理页确认启用 `memory-cabinet` 即可生效。详细说明见 [adapters/antigravity/README.md](./adapters/antigravity/README.md)。

#### 2. OpenAI Codex（MCP 工具 + 桌面端左侧栏入口）
安装脚本会自动做两件事：
1. 安装 Skill 到 `~/.codex/skills/memory-cabinet/`；
2. 先把原有的 `~/.codex/config.toml` 备份为 `~/.codex/config.toml.bak.memory-cabinet`，再自动写入或更新 `[mcp_servers.memory_cabinet]`（重复运行也不会写重）。

**让 Codex 每轮稳定遵守记忆柜规矩**：把 [adapters/codex/AGENTS.snippet.md](./adapters/codex/AGENTS.snippet.md) 里的 4 条简短约定粘到你的 `~/.codex/AGENTS.md` 末尾（不会改你原有的其他规则）。

**Codex 桌面端左侧栏入口**：本项目的 MCP 服务已原生适配 Codex Desktop 的 **MCP Apps**，重启 Codex 桌面端后可以直接在左侧栏一键打开只读记忆柜面板（并跟随明暗主题切换、自动避开旧版页面缓存）。底层的沙箱握手与防缓存细节、以及常见问题排查见 [adapters/codex/README.md](./adapters/codex/README.md)。

#### 3. DeepSeek Harness (DSH) 与旧数据无损搬家
- 升级版插件在 [adapters/dsh/memory-cabinet-inject/](./adapters/dsh/memory-cabinet-inject/) 与 [adapters/dsh/memory-cabinet-panel/](./adapters/dsh/memory-cabinet-panel/)，修好了旧版遇到表情符号（emoji）截断乱码、单日事件卡超过 99 张出错、排序错乱、范围过滤和近况板兼容等问题；
- QQ / 微信等外部机器人配置参考 [adapters/dsh/bridges/qq.md](./adapters/dsh/bridges/qq.md) 与 [adapters/dsh/bridges/wechat.md](./adapters/dsh/bridges/wechat.md)，记得把可见范围限定为 `scopes: ["all", "critical"]`；
- **从旧版 DSH 工作区搬家**：
  ```bash
  node ~/.memory-cabinet/runtime/cli.mjs migrate --from "/path/to/old-dsh-workspace"
  ```
  会自动把核心文件与 `archive/` 搬过来，并把旧目录里其他历史文档原封不动收进 `archive/dsh-legacy/`（目标里已有真实数据时默认拒绝覆盖，加 `--force` 强行覆盖前也会自动留 `.bak` 备份）。

#### 4. 其他标准 MCP 客户端或纯 Skill 环境
- **任意支持 stdio MCP 的客户端**（如 Claude Desktop、Cursor 等）：直接指向 `node ~/.memory-cabinet/runtime/mcp-server.mjs` 就能使用全部 12 个工具；
- **不支持 MCP 的纯终端 / Skill 环境**：直接挂载 [skill/memory-cabinet/](./skill/memory-cabinet/)，通过内置脚本或命令行使用（详见 [skill/README.md](./skill/README.md)）。

---

## 12 个 MCP 工具速查表

| 工具名 | 性质 | 核心入参 | 说明 |
| :--- | :--- | :--- | :--- |
| `memory_boot` | 只读 | `scopes?`, `projectDir?`, `client?`, `root?` | 读取按可见范围过滤后的 `HOT.md`、有效 `NOW.md` 与项目交接卡 |
| `memory_brief` | 只读 | `keywords`, `limit?`, `deep?`, `includeSuperseded?`, `includePrivate?` | 按关键词搜卡片和便签；开 `deep: true` 可深入翻查 `archive/`（包括 `.jsonl` 聊天记录） |
| `memory_read_card` | 只读 | `cardId` | 读取指定事件卡（如 `E-2026-01-01-01`）的完整原文 |
| `memory_audit` | 只读 | `root?` | 检查便签字数超没超、有没有失效引用、范围标签对不对、久未处理的候选与过期近况 |
| `memory_open_panel` | 只读 | `query?`, `projectDir?`, `root?` | 返回记忆柜汇总数据，并触发客户端只读面板打开 |
| `memory_propose` | 写候选 | `observation`, `targetLayer?`, `source?`, `advice?`, `allowDuplicate?` | 默认安全入口：先把观察写进 `CANDIDATES.md` 草稿区（已有相同或已驳回记录时自动防重） |
| `memory_promote` | 写正式 | `candidateId`, `confirmedByUser?`, `targetLayer?`, `hotId?`, `scope?`, `reviewBy?` | 把候选转正写入 `EVENTS.md`（需要时顺带写入 `HOT.md` / `NOW.md`），自动沿用原建议层 |
| `memory_reject` | 写候选 | `candidateId`, `reason?` | 驳回一条候选并保留记录，防止各个 AI 以后反复提同一条 |
| `memory_record` | 写正式 | `fact`, `explicitUserRequest?`, `title?`, `targetLayer?`, `hotId?`, `scope?`, `reviewBy?` | 你亲口说「记住这个」时直接写入正式记忆 |
| `memory_supersede` | 写正式 | `oldCardId`, `fact`, `confirmedByUser: true`, `title?`, `hotSummary?` | 把旧卡标为已被新决定替代（保留历史），建新卡并同步更新相关便签 |
| `memory_forget` | 删正式 | `cardId?`, `hotId?`, `confirmedByUser: true`, `reason?` | 删卡并把 `HOT.md` / `NOW.md` 里的相关引用一起清干净（兼容旧 DSH `结论指针`） |
| `memory_archive_now` | 写正式 | `nowId`, `promoteToEvent?`, `note?` | 收起过期或做完的近况，可选顺手存成一张正式事件卡 |

> 所有写入工具都只放行白名单里列出的参数，会自动拦掉伪造字段、非法编号或带换行标题注入的内容。

---

## CLI 命令行速查表

可直接运行 `node packages/core/cli.mjs <cmd>`（部署好独立运行时后也可以用 `node ~/.memory-cabinet/runtime/cli.mjs <cmd>`）：

```bash
# 初始化空记忆房间
node packages/core/cli.mjs init [--root <dir>] [--force]

# 开局按范围导出注入内容（加 --no-log 可不写读取记录）
node packages/core/cli.mjs boot [--scopes all,main,critical] [--client cli] [--no-log]

# 检索记忆（加 --deep 深入搜 archive/ 含 .jsonl；加 --include-superseded 包含已被替代的旧卡）
node packages/core/cli.mjs brief 关键词1 关键词2 [--deep] [--limit 5]

# 读取单张事件卡原文
node packages/core/cli.mjs read-card E-2026-01-01-01

# 健康检查（字数、引用、替代链、久未处理的候选、过期近况）
node packages/core/cli.mjs audit [--json]

# 候选提议 / 批准转正 / 驳回
node packages/core/cli.mjs propose --obs "观察到的偏好" --layer HOT
node packages/core/cli.mjs promote --id C-2026-01-01-01 --confirm
node packages/core/cli.mjs reject --id C-2026-01-01-01 --reason "一次性闲聊"

# 直接记录 / 更新旧想法 / 彻底删掉 / 收起近况
node packages/core/cli.mjs record --fact "明确要记的事实" --layer HOT --hot-summary "简短便签" --explicit
node packages/core/cli.mjs supersede --old E-2026-01-01-01 --fact "更新后的决定" --confirm
node packages/core/cli.mjs forget --card E-2026-01-01-01 --confirm
node packages/core/cli.mjs archive-now --id N-01 --promote

# 切换写入权限档位
node packages/core/cli.mjs set-autonomy conservative|semi-auto|auto

# 从旧 DSH 工作区无损迁移 / 一键同步本机 Antigravity 与 Codex 历史问答
node packages/core/cli.mjs migrate --from "/path/to/old-dsh" [--force]
node packages/core/cli.mjs sync-chats [--reset] [--json]

# 启动本地只读 Web 面板 / 启动 stdio MCP 服务
npm run ui
npm run mcp
```

---

## 只读面板与安全设计

1. **为什么保证“看得到、改不坏”**：
   - 面板服务（`packages/ui/server.mjs`）只允许本机访问，后台拒绝一切写入请求，打开前后整个记忆柜文件夹没有任何字节变化（具体的请求拦截、响应头与沙箱握手机制见 [packages/ui/README.md](./packages/ui/README.md)）。
2. **面板里能看到什么**：
   - 5 个清楚的页签：**便签**、**近况**、**事件卡**（支持空格多词筛选，也能走 MCP 远端搜）、**候选**（把还没批的和已处理过的分开展示）、**审计与记录**（健康检查结果 + `archive/` 历史档案分类统计 + 项目交接卡 + 读取/修改流水）；
   - 自动适应宿主软件（如 Antigravity / Codex）的明暗主题，不会被全局样式盖掉配色。
3. **多端同时写不会写坏 + 隐私红线**：
   - 每次写入都会先抢占 `.cabinet.lock` 防冲突锁（卡死留下的过期锁会自动清理），并先把内容写进临时文件再整体替换正式文件，多个 AI 同时操作也不会把 Markdown 写坏半截；
   - 初始化时会自动在 `~/.memory-cabinet/` 里生成保护性 `.gitignore`；**切勿把 `~/.memory-cabinet/` 中的真实个人数据提交进任何公开仓库**。

---

## Token 开销与性能参考

实测在一个包含 **5 条长期便签 + 10 张核心事件卡 + 242 份归档文件（31.5 MB，含 1.7 万条历史 `.jsonl` 聊天记录）** 的真实个人库上：

| 场景 | 耗时 | 额外 Token 消耗 |
| :--- | :--- | :--- |
| 打开 / 刷新只读面板（Antigravity & Codex） | ~10–15 ms | **0 tokens**（纯本地读盘） |
| 健康检查（`audit`） | ~5 ms | **0 tokens** |
| 新对话开局注入（`HOT.md` 精简后约 400 字） | <10 ms | 约 **250–350 tokens**（仅新会话读取一次） |
| 31.5 MB 历史归档平时常驻 | — | **0 tokens**（默认完全不进上下文） |
| 按需全库深搜（`memory_brief --deep`，含 21 MB `.jsonl`） | ~230 ms | 仅返回命中的前几条短片段（几百字） |

---

## 目录结构与自动化测试

```text
memory-cabinet/
├── packages/
│   ├── core/            # 解析器、加锁写入(ops/*)、中英+JSONL检索、跨文件检查、CLI → packages/core/README.md
│   ├── mcp-server/      # 零依赖 stdio MCP 服务（12 工具 + MCP Apps 只读面板资源） → packages/mcp-server/README.md
│   └── ui/              # 共享只读前端渲染器与 127.0.0.1 HTTP 服务 → packages/ui/README.md
├── adapters/
│   ├── antigravity/     # Antigravity 完整插件（Hook + MCP + Sidecar + Skill） → adapters/antigravity/README.md
│   ├── codex/           # Codex Skill + config.toml 示例 + 规则片段 → adapters/codex/README.md
│   └── dsh/             # 升级版 DSH 注入/面板插件 + QQ/微信范围隔离 → adapters/dsh/README.md
├── skill/               # 跨客户端通用独立 Skill（无 MCP 时的命令行与脚本包） → skill/README.md
├── scripts/install.mjs  # 跨端安装器与独立运行时打包器
├── examples/synthetic/  # 100% 虚构的演示库（零真实个人信息）
├── test/                # 自动化回归测试套件（core / mcp / ui / run-all）
├── 先看这个.md           # 面向非开发者的 5 分钟极速上手手册
└── README.md            # 本完整文档
```

**各模块详细文档直达**：
- 核心引擎与 CLI：[packages/core/README.md](./packages/core/README.md)
- MCP 服务与工具协议：[packages/mcp-server/README.md](./packages/mcp-server/README.md)
- 只读面板与沙箱握手：[packages/ui/README.md](./packages/ui/README.md)
- Antigravity 插件：[adapters/antigravity/README.md](./adapters/antigravity/README.md)
- Codex 桌面端 / CLI 接入与排障：[adapters/codex/README.md](./adapters/codex/README.md)
- DSH 双插件与搬家指南：[adapters/dsh/README.md](./adapters/dsh/README.md)
- 无 MCP 客户端通用包：[skill/README.md](./skill/README.md)

运行全套 5 组（42 项）自动化测试：

```bash
npm test
```

测试覆盖：
- `test/core.test.mjs`（11 组）：空库静默、三档权限拦截、范围过滤、近况过期归档、替代旧卡与删卡同步清干净关联便签、中英及 `.jsonl` 深搜、私密档案隔离、旧 DSH 迁移与双范围兼容、过期写锁恢复、注入防护与 TOML 解析边界；
- `test/mcp.test.mjs`（4 组）：真实子进程 stdio `2025-11-25` 握手、12 工具端到端链路、内容哈希 MCP App 资源与畸形 JSON 容错；
- `test/ui.test.mjs`（5 组）：只读 API、`405`/`400` 拦截、目录逐字节不变性，以及内嵌沙箱握手重试实跑；
- `adapters/dsh/memory-cabinet-{inject,panel}/test/selftest.mjs`（22 组）：DSH 双插件完整回归。

---

## 常见问题（FAQ）

**Q1：为什么只读面板不能直接在页面上点按钮修改记忆？**  
A：故意分开的。把“看”和“改”隔开，既不用担心手滑点错改坏记忆或暴露修改接口，又能保证每笔修改都走统一的权限校验、格式检查，并记录到 `audit-log.jsonl` 方便查账。需要修改时，直接在聊天里告诉 AI（或用编辑器直接改 `~/.memory-cabinet/` 里的 Markdown 文件）。

**Q2：更新代码或重新同步 `runtime` 后，Codex / Antigravity 面板没立刻变？**  
A：两端正在运行的后端进程会把旧代码留在内存里。同步完 `runtime` 后，完全退出重开（`Cmd + Q`）Codex 桌面端，或者重载 Antigravity 插件，就能加载新版（本项目的面板地址自动带内容哈希，重连后不会踩到旧缓存）。

**Q3：为什么日常聊天不会泄露我的 `PRIVATE.md` 或 `MEDS.md`？**  
A：一方面它们只存放在 `archive/` 中，平时 0 注入；另一方面即使开启 `memory_brief --deep`，搜索器默认也会跳过 `PRIVATE.md` / `MEDS.md`，只有主对话在明确相关话题下显式传 `includePrivate: true` 才会读取。

**Q4：如何在聊天里让 AI 遵守旧记忆，同时保持自然语气？**  
A：`HOT.md` 只放最核心的个人偏好、方向与边界（建议控制在 300–800 字以内），不要把旧平台的人设脚本或长篇操作手册塞进长期便签；其余历史背景交给 `EVENTS.md` 和 `archive/` 按需搜索就行。

---

## License

MIT — see [LICENSE](./LICENSE).
