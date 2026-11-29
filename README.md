# 记忆柜 / Memory Cabinet (v1.0)

> **Own the state, rent the intelligence.**  
> 一个**零第三方依赖、纯本地 Markdown** 的跨 AI 个人记忆系统：**每轮按需想起、三档可控写入、删卡彻底遗忘、全端纯只读可视**。

- 新手 5 分钟极速上手：[先看这个.md](./先看这个.md)
- 开源协议：[MIT License](./LICENSE)
- 运行环境：仅需 **Node.js 18+**（零 `npm install`，零外部依赖）

---

## English Overview

**Memory Cabinet** is a zero-dependency, human-auditable personal memory system built on plain local Markdown files and Node.js built-ins. Instead of locking your context inside a single AI vendor's cloud or dumping noisy vector hits into every prompt, it maintains a structured 5-layer local vault (`~/.memory-cabinet/`) shared seamlessly across **Antigravity**, **OpenAI Codex** (including native Codex Desktop left-sidebar MCP App support), and **DeepSeek Harness (DSH)** via **MCP**, **Skills**, **Lifecycle Hooks**, and **Read-Only UI Panels**.

Key traits:
- **Human-first governance**: Conservative Tier-1 autonomy by default — AI proposes into `CANDIDATES.md`, and only writes permanent memory when you approve or explicitly say "remember this".
- **True forgetting & evolution tracking**: `forget` cascades across cards and summaries without leaving dangling ghosts; `supersede` preserves how your thinking evolved over time.
- **Strictly read-only UI**: Local web UI (`127.0.0.1`), Antigravity right-sidecar, and Codex MCP App panel accept `GET`/`HEAD` only (`405` on all write verbs) and never mutate vault files.
- **Fast deep recall with privacy isolation**: Keep lightweight hot notes (`~300–800 tokens`) in active context while archiving tens of megabytes of `.md`/`.txt`/`.jsonl` history under `archive/` at zero idle token cost — with sensitive files (`PRIVATE.md`, `MEDS.md`) excluded by default.

---

## 目录

1. [为什么做《记忆柜》？](#为什么做记忆柜)
2. [整体架构与跨端协同](#整体架构与跨端协同)
3. [五层记忆模型详解](#五层记忆模型详解)
4. [三档自主权旋钮与配置项](#三档自主权旋钮与配置项)
5. [快速开始与三端接入指南](#快速开始与三端接入指南)
6. [12 个 MCP 工具速查表](#12-个-mcp-工具速查表)
7. [CLI 命令行速查表](#cli-命令行速查表)
8. [纯只读界面与安全契约](#纯只读界面与安全契约)
9. [Token 开销与性能参考](#token-开销与性能参考)
10. [目录结构与自动化测试](#目录结构与自动化测试)
11. [常见问题（FAQ）](#常见问题faq)

---

## 为什么做《记忆柜》？

市面上多数 AI 记忆方案上来就做“全自动黑盒提取 + 向量灌库”。用上两周后，常见四个痛点：
1. **越用越脏**：随口玩笑、临时报错和早已过时的旧计划混在一起被塞进每轮提示词，AI 反而越来越笨；
2. **删不干净**：明明让 AI“忘掉这件事”，换个对话它又从摘要或向量副本里冒出来；
3. **平台绑死**：你在工具 A 攒了半年的偏好和决定，切去工具 B 一切归零；
4. **越权串台**：把主对话里私人的背景和规划，漏给了外部机器人（QQ / 微信）或子代理。

《记忆柜》把重心放在**人可控的记忆治理**：

| 对比维度 | 传统黑盒云端记忆 | 记忆柜（Memory Cabinet） |
| :--- | :--- | :--- |
| **存储载体** | 闭源云端数据库 / 向量库，难审计 | 纯本地 UTF-8 Markdown + JSONL（`~/.memory-cabinet/`），随时用编辑器查看 |
| **写入控制** | 模型暗中自动提取，易塞入噪音 | **三档自主权旋钮**，默认第 1 档保守试用（先写候选区，本人点头才落盘） |
| **遗忘与演化** | 删不净或直接覆盖丢失上下文 | `forget` 双向级联清理不留幽灵；`supersede` 保留旧想法演变链 |
| **跨端共享** | 绑定单一客户端 | **一套本地库，Antigravity / Codex / DSH / CLI 实时共享** |
| **隐私边界** | 全量混在一起 | `all / main / critical` 可见范围过滤；`PRIVATE.md` / `MEDS.md` 默认深搜隔离 |
| **界面安全** | 混杂读写，误点可能改坏数据 | **严格只读面板**（`127.0.0.1`，仅 `GET/HEAD`），零第三方依赖 |

---

## 整体架构与跨端协同

```text
                       ┌────────────────────────────────────┐
                       │   ~/.memory-cabinet/ (唯一数据源)   │
                       │  HOT.md · NOW.md · EVENTS.md       │
                       │  CANDIDATES.md · config.json       │
                       │  archive/ (历史文档 & .jsonl 原文)  │
                       └─────────────────┬──────────────────┘
                                         │ 原子写 + 写锁 (.cabinet.lock)
                      ┌──────────────────┴──────────────────┐
                      │      packages/core (零依赖引擎)      │
                      │ parser · ops · search · audit · ui  │
                      └──────┬───────────┬───────────┬──────┘
                             │           │           │
          ┌──────────────────▼──┐  ┌─────▼────────┐ ┌▼─────────────────────┐
          │     Antigravity     │  │ OpenAI Codex │ │ DeepSeek Harness(DSH)│
          ├─────────────────────┤  ├──────────────┤ ├──────────────────────┤
          │· SessionStart Hook  │  │· MCP 工具集   │ │· memory-cabinet-     │
          │· 12 个 MCP 工具      │  │· 桌面端左侧栏 │ │  inject / panel 插件  │
          │· 右侧栏只读 Sidecar  │  │  MCP App面板  │ │· QQ / 微信 scopes    │
          │· Skill + AGENTS.md  │  │· Skill+规则   │ │  外端隔离            │
          └─────────────────────┘  └──────────────┘ └──────────────────────┘
```

核心设计原则：**记忆跟人走，交接跟项目走**。
- 个人偏好、长期方向、历史事件卡和归档原文统一放在用户目录 `~/.memory-cabinet/`（可通过 `MEMORY_CABINET_HOME` 覆盖）；
- 具体代码项目的临时进度交接（`S0_HANDOFF.md`）留在对应项目目录内，不会污染其他项目的对话。

---

## 五层记忆模型详解

### 1. 热记忆便签：`HOT.md`
每轮开局轻量贴在 AI 眼前的核心长期摘要（默认预算上限 `3000` 字符）。每条带编号、**可见范围（scope）**与可选**事件卡反向引用（`refs:`）**：

```markdown
### U-01｜all｜refs: E-2026-01-01-01
回复默认先给结论再展开，技术选型尽量用大白话说明权衡。

### U-02｜critical｜all
遇到高风险修改或删除操作，必须先讲清影响范围再等确认。

### M-01｜main｜refs: E-2026-01-02-01
仅限主对话可见的个人长期规划与边界提醒（外部通道自动过滤）。
```

- **可见范围说明**：
  - `all`：跨端通用（主对话与外部通道均可见）；
  - `main`：仅主对话可见（QQ / 微信 / 子代理等外部通道配置 `["all", "critical"]` 时自动过滤）；
  - `critical`：关键原则，支持单标或双标（如 `critical｜all`）。

### 2. 短期近况板：`NOW.md`
专门承接“这两周备考 / 某项目冲刺 / 临时出差”等短期状态，避免短期事混进长期便签后永远没人清。每条必须带有效公历复核日 `review_by: YYYY-MM-DD`：

```markdown
### N-01｜review_by: 2026-12-15｜refs: E-2026-11-20-01
这两周重点准备期末考试，日常问答尽量精简直接。
```

- 到期后的近况**自动停止注入**，并在巡检与开局提醒中提示你归档（`memory_archive_now`）或续期。

### 3. 事件卡权威库：`EVENTS.md`
事实的**唯一权威来源**。便签只是它的精简投影，任何有争议或需追溯细节的结论都以事件卡为准：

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

- **演进追踪（`supersede`）**：当你改变想法或更新决定时，旧卡保留历史记录并标记 `状态：已被 E-... 替代`（默认检索自动隐藏旧卡，传入 `includeSuperseded: true` 可追溯历史），新卡自动继承并联动更新关联便签（若一条便签被多张卡共用且未显式给新摘要，则仅更新 `refs:` 指针、不误覆写整段正文）。
- **真正遗忘（`forget`）**：删卡时同步清理 `HOT.md` / `NOW.md` 中的 `refs:` 引用（并兼容清理旧 DSH 仅通过 `结论指针` 独占关联的便签），不留悬空引用或“删不掉的幽灵记忆”。

### 4. 待裁决候选区：`CANDIDATES.md`
防止 AI 把随口闲聊或未确认的猜测直接写入长期记忆的缓冲带：

```markdown
| 编号 | 日期 | 观察到什么 | 来源 | 建议层 | 建议处理 | 状态 |
|---|---|---|---|---|---|---|
| C-2026-11-20-01 | 2026-11-20 | 偏好每周五做一次任务复盘 | 对话观察（codex） | NOW | 待本人确认是否写入 | 待确认 |
```

- **自动防重**：相同或已被驳回的观察再次提议时自动拦截返回原编号，不反复打扰；
- **超期提醒**：超过 `candidateStaleDays`（默认 7 天）未裁决自动触发巡检告警；
- **向后兼容**：原生兼容旧 DSH 的 6 列表格、`Q-` 等外部通道前缀，以及 `## 已作废` / `## 已裁决` 4–5 列历史表。

### 5. 冷归档库 `archive/` 与项目交接卡 `S0_HANDOFF.md`
- **`archive/`**：存放历史专题文档、迁移自旧系统的原件、历史聊天记录与 `.jsonl` 导出文件。**平时 0 token 不进上下文**；调用 `memory_brief` 且开启 `deep: true` 时，可按行预筛检索 `.md` / `.txt` / `.jsonl` 并返回真实行号与片段，且默认跳过 `PRIVATE.md` / `MEDS.md`（仅在明确涉及相关话题且传入 `includePrivate: true` 时读取）。
- **`S0_HANDOFF.md`**（可选）：放在具体代码项目根目录（或 `memory/S0_HANDOFF.md`），开局仅精准提取 `## 下一步` 与 `## 卡外说明` 两节，长篇背景自动忽略。

---

## 三档自主权旋钮与配置项

通过 `~/.memory-cabinet/config.json`（或 CLI `set-autonomy`）随时切换 AI 的写入权限：

| 档位 | 配置值 | `memory_propose` 写候选 | 写 `EVENTS.md` / `NOW.md` | 改 `HOT.md` 便签 | 删卡 / 替代（`forget` / `supersede`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1 档（默认）** | `conservative` | 允许 | 需本人明确同意 | 需本人明确同意 | 必须本人明确同意 |
| **2 档** | `semi-auto` | 允许 | 自动放行 | 仍需本人确认 | 必须本人明确同意 |
| **3 档** | `auto` | 允许 | 自动放行 | 自动放行 | 必须本人明确同意 |

> 无论哪一档，**删除记忆（`forget`）与替代旧卡（`supersede`）始终要求 `confirmedByUser: true`**，且每次写入都会记录到 `logs/audit-log.jsonl`。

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

### 记忆库目录解析优先级
1. 显式参数 `--root <dir>`（或 MCP 工具入参 `root`）
2. 环境变量 `MEMORY_CABINET_HOME`
3. 默认全局目录 `~/.memory-cabinet/`

---

## 快速开始与三端接入指南

### 第 0 步：零风险试玩（使用全合成演示库）

```bash
git clone https://github.com/liuwenhai-hnu/memory-cabinet.git
cd memory-cabinet

# 1. 运行全部 5 组自动化测试（无需 npm install）
npm test

# 2. 用合成示例数据拉起本地只读面板（浏览器打开输出地址）
MEMORY_CABINET_HOME=./examples/synthetic npm run ui
```

### 第 1 步：一键布置个人记忆房间并接入本机客户端

```bash
# 初始化 ~/.memory-cabinet/、打包独立运行时，并同时安装 Antigravity 与 Codex 适配
node scripts/install.mjs --init-vault --install-runtime --target antigravity,codex
```

支持按需组合参数（兼容 `--key val` 与 `--key=val`）：
- `--init-vault`：创建干净的 `~/.memory-cabinet/`（已有真实数据时绝不覆盖）；
- `--install-runtime`：将无依赖运行时同步到 `~/.memory-cabinet/runtime/`；
- `--target antigravity,codex`：按需安装一个或多个客户端适配（单选 `codex` 时若缺失 `runtime` 会自动补装）；
- `--root <dir>`：自定义记忆库路径。

### 各客户端接入详情

#### 1. Antigravity（完整原生体验）
安装器会将完整插件部署到 `~/.gemini/config/plugins/memory-cabinet/`，包含：
- **开局自动注入 Hook**（`hooks/session-start.mjs`）：新会话启动时静默读取有效便签与近况（空房间时 0 输出、不写日志）；
- **12 个标准 MCP 工具**（`mcp_config.json`）；
- **右侧栏纯只读 Sidecar 面板**（`sidecars/panel/`）：自动拉起本地只读服务并自适应 Antigravity 深浅主题；
- **跨对话规范与 Skill**（`rules/AGENTS.md` + `skills/memory-cabinet/SKILL.md`）。

> 在 Antigravity 插件管理页确认启用 `memory-cabinet` 即可生效。

#### 2. OpenAI Codex（MCP + 桌面端左侧栏原生入口）
安装器会自动完成：
1. 安装 Skill 到 `~/.codex/skills/memory-cabinet/`；
2. 备份原有 `~/.codex/config.toml` 为 `~/.codex/config.toml.bak.memory-cabinet`，再幂等写入 `[mcp_servers.memory_cabinet]`。

**让 Codex 每轮稳定遵守记忆柜规矩**：将 [adapters/codex/AGENTS.snippet.md](./adapters/codex/AGENTS.snippet.md) 中的 4 条简短约定追加到你的 `~/.codex/AGENTS.md` 末尾（不改原有规则）。

**Codex 桌面端左侧栏入口**：本项目的 MCP 服务已原生适配 Codex Desktop 的 **MCP Apps** 协议：
- 支持 `2025-11-25` 握手与 `text/html;profile=mcp-app`；
- `memory_open_panel` 声明了 `openai/ui: { entrypoints: [{ type: "global" }] }` 及亮/暗双色矢量图标，重启 Codex 桌面端后即可作为侧栏入口直接打开；
- 面板使用带内容哈希的防缓存 URI（`ui://memory-cabinet/panel-<hash>.html`，兼容别名 `ui://memory-cabinet/panel.html`），内嵌 `<script type="module">` 完整实现了 `2026-01-26` 的 `ui/initialize` → `ui/notifications/initialized`（含首包防丢重试）、`ping` 应答、宿主明暗主题同步与 `tools/call` 实时刷新。

#### 3. DeepSeek Harness (DSH) 与旧数据无损搬家
- 升级版插件位于 [adapters/dsh/memory-cabinet-inject/](./adapters/dsh/memory-cabinet-inject/) 与 [adapters/dsh/memory-cabinet-panel/](./adapters/dsh/memory-cabinet-panel/)，已修复原版 emoji 码点截断、事件卡序号封顶、排序、范围过滤和近况板兼容等全部历史问题；
- QQ / 微信等外部桥接配置请参考 [adapters/dsh/bridges/qq.md](./adapters/dsh/bridges/qq.md) 与 [adapters/dsh/bridges/wechat.md](./adapters/dsh/bridges/wechat.md)，务必限制为 `scopes: ["all", "critical"]`；
- **从旧版 DSH 工作区搬家**：
  ```bash
  node ~/.memory-cabinet/runtime/cli.mjs migrate --from "/path/to/old-dsh-workspace"
  ```
  会自动迁移核心文件与 `archive/`，并把旧目录里其他历史文档原封不动收进 `archive/dsh-legacy/`（目标已有真实数据时默认拒覆盖，确认覆盖加 `--force` 会自动留 `.bak` 备份）。

#### 4. 其他标准 MCP 客户端或纯 Skill 环境
- **任意支持 stdio MCP 的客户端**（如 Claude Desktop、Cursor 等）：直接指向 `node ~/.memory-cabinet/runtime/mcp-server.mjs` 即可获得全部 12 个工具；
- **不支持 MCP 的纯终端 / Skill 环境**：直接挂载 [skill/memory-cabinet/](./skill/memory-cabinet/)，通过内置脚本或 CLI 即可使用。

---

## 12 个 MCP 工具速查表

| 工具名 | 性质 | 核心入参 | 说明 |
| :--- | :--- | :--- | :--- |
| `memory_boot` | 只读 | `scopes?`, `projectDir?`, `client?`, `root?` | 读取按 scope 过滤后的 `HOT.md`、有效 `NOW.md` 与项目交接卡 |
| `memory_brief` | 只读 | `keywords`, `limit?`, `deep?`, `includeSuperseded?`, `includePrivate?` | 卡片级中英混合检索；`deep: true` 下潜检索 `archive/`（含 `.jsonl`） |
| `memory_read_card` | 只读 | `cardId` | 读取指定事件卡（如 `E-2026-01-01-01`）的完整原文 |
| `memory_audit` | 只读 | `root?` | 检查便签预算、悬空引用、双范围合法性、超期候选与过期近况 |
| `memory_open_panel` | 只读 | `query?`, `projectDir?`, `root?` | 返回面板概览并触发客户端只读 MCP App 视图 |
| `memory_propose` | 写候选 | `observation`, `targetLayer?`, `source?`, `advice?`, `allowDuplicate?` | 默认安全入口：写入 `CANDIDATES.md`（自动防重） |
| `memory_promote` | 写正式 | `candidateId`, `confirmedByUser?`, `targetLayer?`, `hotId?`, `scope?`, `reviewBy?` | 将候选晋升入 `EVENTS.md`（及可选 `HOT.md` / `NOW.md`），自动继承建议层 |
| `memory_reject` | 写候选 | `candidateId`, `reason?` | 驳回候选并保留记录，防止各端 AI 反复提议 |
| `memory_record` | 写正式 | `fact`, `explicitUserRequest?`, `title?`, `targetLayer?`, `hotId?`, `scope?`, `reviewBy?` | 用户亲口说「记住这个」时直接写入正式记忆 |
| `memory_supersede` | 写正式 | `oldCardId`, `fact`, `confirmedByUser: true`, `title?`, `hotSummary?` | 保留旧卡历史轨迹并生成替代新卡，同步联动更新关联指针 |
| `memory_forget` | 删正式 | `cardId?`, `hotId?`, `confirmedByUser: true`, `reason?` | 删卡并级联清理 `HOT.md` / `NOW.md` 引用（兼容旧 DSH `结论指针`） |
| `memory_archive_now` | 写正式 | `nowId`, `promoteToEvent?`, `note?` | 清理到期/完成近况，可选同时沉淀为正式事件卡 |

> 所有写工具均采用严格参数白名单，拒绝伪造内部字段、非法 ID 格式或 Markdown 换行标题注入。

---

## CLI 命令行速查表

可直接运行 `node packages/core/cli.mjs <cmd>`（或安装运行时后用 `node ~/.memory-cabinet/runtime/cli.mjs <cmd>`）：

```bash
# 初始化空记忆房间
node packages/core/cli.mjs init [--root <dir>] [--force]

# 开局按范围导出注入内容（加 --no-log 可不写注入日志）
node packages/core/cli.mjs boot [--scopes all,main,critical] [--client cli] [--no-log]

# 检索记忆（加 --deep 深搜 archive/ 含 .jsonl；加 --include-superseded 含历史替代卡）
node packages/core/cli.mjs brief 关键词1 关键词2 [--deep] [--limit 5]

# 读取单张事件卡原文
node packages/core/cli.mjs read-card E-2026-01-01-01

# 健康巡检（字数、指针、悬空替代链、超期候选、到期近况）
node packages/core/cli.mjs audit [--json]

# 候选提议 / 晋升 / 驳回
node packages/core/cli.mjs propose --obs "观察到的偏好" --layer HOT
node packages/core/cli.mjs promote --id C-2026-01-01-01 --confirm
node packages/core/cli.mjs reject --id C-2026-01-01-01 --reason "一次性闲聊"

# 直接记录 / 迭代替代 / 彻底遗忘 / 归档近况
node packages/core/cli.mjs record --fact "明确要记的事实" --layer HOT --hot-summary "简短便签" --explicit
node packages/core/cli.mjs supersede --old E-2026-01-01-01 --fact "更新后的决定" --confirm
node packages/core/cli.mjs forget --card E-2026-01-01-01 --confirm
node packages/core/cli.mjs archive-now --id N-01 --promote

# 切换自主权档位
node packages/core/cli.mjs set-autonomy conservative|semi-auto|auto

# 从旧 DSH 工作区无损迁移
node packages/core/cli.mjs migrate --from "/path/to/old-dsh" [--force]

# 启动本地只读 Web 面板 / 启动 stdio MCP 服务
npm run ui
npm run mcp
```

---

## 纯只读界面与安全契约

1. **严格只读保障**：
   - 本地服务（`packages/ui/server.mjs`）强制仅绑定 `127.0.0.1`（拒绝暴露到局域网）；
   - 仅允许 `GET` / `HEAD` 请求，`POST` / `PUT` / `DELETE` / `PATCH` 一律返回 `405 Method Not Allowed`；畸形 URL 返回 `400` 不崩溃；
   - 测试套件逐字节校验访问前后整个记忆柜目录 0 字节变更。
2. **界面能力**：
   - 5 个清晰页签：**便签**、**近况**、**事件卡**（支持空格多词过滤与 MCP 远端检索）、**候选**（待裁决与已裁决历史分离）、**审计与记录**（健康巡检 + 已归档历史库分类统计 + 项目交接卡 + 注入/变更流水）；
   - 全部样式变量采用 `--mc-*` 专属前缀，避免被宿主 WebView（如 Antigravity / Codex）的全局主题变量覆盖；
   - 全量 DOM 使用 `textContent` / `createTextNode` 构造，杜绝 XSS。
3. **并发安全与隐私红线**：
   - 所有写入操作经由临时文件原子重命名 + `.cabinet.lock` 排他锁（含归属令牌与过期锁自动恢复），多端并发读写不互相踩踏；
   - 初始化时自动在 `~/.memory-cabinet/` 内写入保护性 `.gitignore`；**切勿把 `~/.memory-cabinet/` 中的真实个人数据提交进任何公开仓库**。

---

## Token 开销与性能参考

实测在一个包含 **5 条热便签 + 10 张核心事件卡 + 242 份归档文件（31.5 MB，含 1.7 万条历史 `.jsonl` 聊天记录）** 的真实个人库上：

| 场景 | 耗时 | 额外 Token 消耗 |
| :--- | :--- | :--- |
| 打开 / 刷新只读面板（Antigravity & Codex） | ~10–15 ms | **0 tokens**（纯本地读盘） |
| 健康巡检（`audit`） | ~5 ms | **0 tokens** |
| 新对话开局注入（`HOT.md` 精简后约 400 字） | <10 ms | 约 **250–350 tokens**（仅新会话注入一次） |
| 31.5 MB 历史归档平时常驻 | — | **0 tokens**（默认完全不进上下文） |
| 按需全库深搜（`memory_brief --deep`，含 21 MB `.jsonl`） | ~230 ms | 仅返回命中的前几条短片段（几百字） |

---

## 目录结构与自动化测试

```text
memory-cabinet/
├── packages/
│   ├── core/            # 解析器、加锁原子写(ops/*)、中英+JSONL检索、跨文件巡检、CLI → packages/core/README.md
│   ├── mcp-server/      # 零依赖 stdio MCP 服务（12 工具 + MCP Apps 只读 UI 资源） → packages/mcp-server/README.md
│   └── ui/              # 共享纯只读前端渲染器与 127.0.0.1 HTTP 服务 → packages/ui/README.md
├── adapters/
│   ├── antigravity/     # Antigravity 完整插件（Hook + MCP + Sidecar + Skill） → adapters/antigravity/README.md
│   ├── codex/           # Codex Skill + config.toml 示例 + 规则片段 → adapters/codex/README.md
│   └── dsh/             # 升级版 DSH 注入/面板插件 + QQ/微信范围隔离 → adapters/dsh/README.md
├── skill/               # 跨客户端通用独立 Skill（无 MCP 兜底脚本 + 模板） → skill/README.md
├── scripts/install.mjs  # 跨端安装器与独立运行时打包器
├── examples/synthetic/  # 100% 虚构合成演示库（零真实个人信息）
├── test/                # 自动化回归测试套件（core / mcp / ui / run-all）
├── 先看这个.md           # 面向非开发者的 5 分钟极速上手手册
└── README.md            # 本完整文档
```

**各模块详细文档直达**：
- 核心引擎与 CLI：[packages/core/README.md](./packages/core/README.md)
- MCP 服务与 Codex MCP Apps：[packages/mcp-server/README.md](./packages/mcp-server/README.md)
- 只读面板与安全契约：[packages/ui/README.md](./packages/ui/README.md)
- Antigravity 插件：[adapters/antigravity/README.md](./adapters/antigravity/README.md)
- Codex 桌面端 / CLI 接入：[adapters/codex/README.md](./adapters/codex/README.md)
- DSH 双插件与搬家指南：[adapters/dsh/README.md](./adapters/dsh/README.md)
- 独立 Skill 兜底包：[skill/README.md](./skill/README.md)

运行全套 5 组（42 项）自动化测试：

```bash
npm test
```

测试覆盖：
- `test/core.test.mjs`（11 组）：空库静默、三档权限拦截、范围过滤、近况过期归档、替代与级联遗忘、中英及 `.jsonl` 深搜、私密档案隔离、旧 DSH 迁移与双范围兼容、过期写锁恢复、注入防护与 TOML 解析边界；
- `test/mcp.test.mjs`（4 组）：真实子进程 stdio `2025-11-25` 握手、12 工具端到端链路、内容哈希 MCP App 资源与畸形 JSON 容错；
- `test/ui.test.mjs`（5 组）：只读 API、`405`/`400` 拦截、目录逐字节不变性、以及内嵌 `<script type="module">` 的 `ui/initialize` 丢包重试握手实跑；
- `adapters/dsh/memory-cabinet-{inject,panel}/test/selftest.mjs`（22 组）：DSH 双插件完整回归。

---

## 常见问题（FAQ）

**Q1：为什么只读面板不能直接点按钮编辑记忆？**  
A：刻意如此。把“查看”与“修改”物理隔离，既能彻底避免误点改坏记忆或暴露本地写接口，又能保证所有写入都经过统一的权限校验、格式检查与 `audit-log.jsonl` 审计。需要修改时，直接在聊天里告诉 AI（或用编辑器直接改 `~/.memory-cabinet/` 里的 Markdown 文件）。

**Q2：更新代码或重新同步 `runtime` 后，Codex / Antigravity 面板没立刻变？**  
A：两端正在运行的 MCP / Sidecar 进程会把旧脚本缓存在内存中。同步完 `runtime` 后，完全重启（`Cmd + Q`）Codex 桌面端或重载 Antigravity 插件即可加载新版（本项目的面板资源 URI 自动带内容哈希，重连后不会命中旧缓存）。

**Q3：为什么日常聊天不会泄露我的 `PRIVATE.md` 或 `MEDS.md`？**  
A：一方面它们只存放在 `archive/` 中，平时 0 注入；另一方面即使开启 `memory_brief --deep`，检索器默认也会跳过 `PRIVATE.md` / `MEDS.md`，只有主对话在明确相关话题下显式传 `includePrivate: true` 才会检索。

**Q4：如何在聊天里让 AI 遵循旧记忆但又保留自然语气？**  
A：`HOT.md` 只放最核心的个人偏好、方向与边界（建议控制在 300–800 字以内），不要把旧平台的人设脚本或冗长操作手册塞进热便签；其余历史背景交给 `EVENTS.md` 和 `archive/` 按需检索即可。

---

## License

MIT — see [LICENSE](./LICENSE).
