# 记忆柜 / Memory Cabinet

简体中文 | [English](./README.en.md) | [在线介绍页与试玩](https://liuwenhai-hnu.github.io/memory-cabinet/) | [零基础 5 分钟上手](./先看这个.md) | [MIT License](./LICENSE) | 仅需 **Node.js 18+**（零第三方依赖；一键接入 Antigravity / Codex 目前支持 **macOS / Linux**，Windows 暂仅支持命令行与网页面板）

**一套放在自己电脑里的跨 AI 个人记忆文件夹**：让 **Antigravity、OpenAI Codex、Claude Desktop、Cursor** 等工具共用同一份本地 Markdown 记忆。开局只带最精简的那几条个人偏好，写长期记忆按你的档位授权，删掉一件事能各处一起清干净，完整问答原文支持 0 额度本地留档，还配了绝对只读的可视化面板。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/panel-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/panel-light.png">
  <img alt="记忆柜纯只读可视化面板" src="./docs/assets/panel-light.png" width="860">
</picture>

---

## 用起来是什么感觉？

- **周一（在 Codex 写代码）**：你顺嘴说了一句“以后遇到抽象概念多画图、先讲结论再展开”。AI 记进了你的记忆柜。
- **周二（在 Antigravity 开全新对话）**：你直接让它讲一门陌生的课——**一句话背景不用重复交代**，它开局就知道按你喜欢的画图方式讲。
- **两周后（改主意或说“忘掉”）**：某件事不作数了，你说“我换想法了”，新决定生效、旧记录留着方便回看；你说“忘掉这件事”，详细账本和桌面便利贴一起清干净，以后开新对话不会再把它当现行设定带出来（**放心，后台存好的历史聊天原文一字不删**）。
- **一个月后（翻某次旧讨论）**：你想起几周前聊过某个方案，就算当时没写进正式卡片，AI 也能从本地存好的完整问答原文里按行翻出当时的原话。

---

## 目录

1. [为什么做《记忆柜》？](#为什么做记忆柜)
2. [怎么工作的（五层结构）](#怎么工作的五层结构)
3. [三档写入权限与配置](#三档写入权限与配置)
4. [3 步快速开始](#3-步快速开始)
5. [客户端接入说明](#客户端接入说明)
6. [13 个 MCP 工具与 CLI 速查](#13-个-mcp-工具与-cli-速查)
7. [Token 开销与性能参考](#token-开销与性能参考)
8. [目录结构、自动化测试与 FAQ](#目录结构自动化测试与-faq)

---

## 为什么做《记忆柜》？

市面上多数 AI 记忆方案，一上来就让 AI 在后台偷偷自动提取、塞进你看不见的云端数据库。用上两周后，常见四个头疼问题：
1. **越用越杂**：随口开的玩笑、一次性的报错和早就不作数的旧计划，全被塞进每轮对话，AI 反而越来越糊涂；
2. **删不干净**：明明跟 AI 说过“忘掉这件事”，换个新对话它又从某个旧摘要或副本里冒出来；
3. **换工具就清零**：你在工具 A 里攒了半年的偏好和决定，切去工具 B 一切从头再来；
4. **公私串台**：把主对话里私人的背景和规划，不小心漏给了外部机器人或子代理。

《记忆柜》换了个做法：**把“记什么、怎么改、怎么删”的决定权交回你自己手里**。

| 对比维度 | 传统云端黑盒记忆 | 记忆柜（Memory Cabinet） |
| :--- | :--- | :--- |
| **存放在哪** | 存在厂商云端数据库里，看不见里面到底记了啥 | **存在你电脑本地的普通 Markdown / JSONL 文件里**，随时用编辑器直接打开看 |
| **怎么写入** | AI 在后台偷偷自己记，容易混进废话或猜错的话 | **默认先放进草稿区，你点头同意后才正式保存**（也可按需调成半自动或全自动） |
| **怎么删改** | 让 AI“忘掉”却删不干净，换个对话又冒出来；改主意会直接盖掉旧记录 | **说“忘掉”就会把账本卡片和关联便签一起清干净（不删历史聊天原文，只撤出日常现行记忆）**；改主意时会留着旧记录做对照，方便回看前因后果 |
| **换工具用** | 绑死在单个软件里，换个 AI 就得从头再来 | **多个 AI 共用同一份本地文件**，Antigravity、Codex、Claude Desktop、Cursor 实时同步 |
| **隐私隔离** | 所有记忆全混在一起，容易公私串台 | **可以分开设置“只给自己看”和“外部通道也能看”**；敏感档案平时默认不会被搜出来 |
| **界面安全** | 查看和修改混在一起，手滑点错容易改坏数据 | **提供一个只能看、不能改的本地只读面板**，不用担心误点改坏 |

---

## 怎么工作的（五层结构）

核心原则：**个人记忆放 `~/.memory-cabinet/` 跟人走，具体代码项目的临时交接留在对应项目目录里**，互相不串台。

### 1. 长期便签：`HOT.md`
每次开新对话时带给 AI 的核心便利贴（Antigravity 开局自动带入；Codex / 其他端通过规则指引调用 `memory_boot` 读取，默认上限 `3000` 字符）。每条带编号、**可见范围（scope）**和可选的**事件卡编号（`refs:`）**：

```markdown
### U-01｜all｜refs: E-2026-01-01-01
回复默认先给结论再展开，技术选型尽量用大白话说明权衡。

### U-02｜critical｜all
遇到高风险修改或删除操作，必须先讲清影响范围再等确认。

### M-01｜main｜refs: E-2026-01-02-01
仅限主对话可见的个人长期规划与边界提醒（外部通道自动过滤）。
```

- **可见范围**：`all`（所有端通用）、`main`（仅本人主对话可见，给外部机器人或子代理用时会自动隐藏）、`critical`（关键原则，也可组合写成 `critical｜all` 表示“所有端都必须遵守的红线”）。

### 2. 短期近况：`NOW.md`
专门放“这两周备考 / 某项目冲刺 / 临时出差”这类过阵子就会失效的事，每条必须带复核日期 `review_by: YYYY-MM-DD`。过了日期后，系统**自动停止把这条近况发给 AI**，并在开局提醒你收进档案或延后日期。

### 3. 正式事件卡：`EVENTS.md`
重要决定和经历的**总账本**。遇到有疑问或需要翻前因后果时，以事件卡为准。

为什么普通做法容易“改完忘旧”或“删不干净”？因为同一条结论往往同时记在**总账本（`EVENTS.md`）**里，又摘了一句话贴在**长期便签（`HOT.md`）**上——只改或只删一边，下回开新对话 AI 还会照着便签把旧事念出来。记忆柜用两条动作管住这件事：
- **换新决定（`supersede`）**：旧卡不会删掉，而是标上 `已被 E-... 替代` 留作历史对照（平时搜索默认只看最新卡，传 `includeSuperseded: true` 可回看全过程）；同时自动同步更新关联便签。
- **彻底忘掉（`forget`）**：必须你明确同意才会执行。删掉事件卡时，把 `HOT.md` 和 `NOW.md` 里挂着它的引用**一起清干净**（若同一条便签同时连着别的事，只摘掉这条引用、保留其余内容），让它彻底退出日常现行记忆；**不会删除 `archive/conversations/` 里的历史聊天原文**。

### 4. 待确认候选区：`CANDIDATES.md`
**AI 的记忆草稿箱**，防止它把随口一句玩笑或猜错的观察直接变成正式记忆。同样的话或你拒绝过的提议再次出现时会自动拦截不刷屏；放满 7 天还没处理的条目会提醒你决定。

### 5. 历史档案库：`archive/`（含自动保存的完整问答原文）
存放专题资料、旧平台迁移原件，以及跨端完整问答原文（`archive/conversations/`，剔除工具刷屏和内部思考过程，只留你的提问和 AI 正式回答）：Antigravity 每轮回复结束会自动 0 额度保存（使用默认目录时还会顺手同步本机最近 3 场 Codex 对话）；单用 Codex 时可随时运行 `sync-chats` 同步；Claude Desktop / Cursor 仅共享核心 Markdown 记忆，不自动归档聊天记录。
- **平时 0 额度消耗**：这些历史文件平时完全不发给 AI；
- **查不到正式卡时自动帮你翻**：调用 `memory_brief` 检索时，如果便签和事件卡里没有完整匹配的结果，本地程序会自动顺手翻找 `archive/conversations/`，围绕关键词截取当时对话的前后几句，需要时还能通过 `memory_read_conversation` 接着翻看前后几轮；
- **敏感档案默认隔离**：存放在 `archive/PRIVATE.md` 里的敏感内容平时搜索与自动翻查都不会读出来，只有在主对话明确聊到相关话题且显式开启 `includePrivate: true` 时才会读取。

---

## 三档写入权限与配置

在 `~/.memory-cabinet/config.json`（或运行 `set-autonomy`）随时调整 AI 能有多大权限写你的记忆库：

| 档位 | 配置值 | 写进候选区（`memory_propose`） | 写 `EVENTS.md` / `NOW.md` | 改 `HOT.md` 便签 | 删卡 / 替代旧卡（`forget` / `supersede`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1 档（默认）** | `conservative` | 允许 | 需要你明确同意 | 需要你明确同意 | 必须你明确同意 |
| **2 档** | `semi-auto` | 允许 | 自动写入 | 仍需你同意 | 必须你明确同意 |
| **3 档** | `auto` | 允许 | 自动写入 | 自动写入 | 必须你明确同意 |

> 无论选哪一档，**删除记忆（`forget`）和替代旧卡（`supersede`）都必须带上 `confirmedByUser: true` 才会放行**，且每次写入都会记进 `logs/audit-log.jsonl`，随时可查。

<details>
<summary>查看 config.json 默认配置与目录定位顺序</summary>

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

记忆库目录按以下顺序寻找：`--root <dir>` 参数 → 环境变量 `MEMORY_CABINET_HOME` → 默认 `~/.memory-cabinet/`。

</details>

---

## 3 步快速开始

### 第 1 步：用自带的虚构数据试玩面板（不动你本机任何文件）

```bash
git clone https://github.com/liuwenhai-hnu/memory-cabinet.git
cd memory-cabinet

# 运行全部 5 组自动化测试（无需 npm install）
npm test

# 用虚构示例数据拉起只读面板，浏览器打开终端输出的地址即可预览
MEMORY_CABINET_HOME=./examples/synthetic npm run ui
```

*(上面是 macOS / Linux 命令；Windows PowerShell 请改用 `$env:MEMORY_CABINET_HOME="./examples/synthetic"; npm run ui`。)*

### 第 2 步：一条命令装进本机

```bash
npm run setup
```

`npm run setup` 会自动初始化 `~/.memory-cabinet/`（绝不覆盖已有数据）、部署无依赖独立程序到 `~/.memory-cabinet/runtime/`，并自动检测本机已安装的 **Antigravity** 和 **Codex** 帮你接好配置（修改原有 `config.toml` 前自动留 `.bak.memory-cabinet` 备份；一键自动接入目前支持 **macOS / Linux**，也可以手动按需指定 `--target antigravity,codex`）。

### 第 3 步：重启客户端生效

- **Codex 桌面端**：按 `Cmd + Q` 完全退出后重开（非 macOS 请完全关闭进程后重开），即可启用全部 13 个 MCP 工具，并可在 Codex 的应用/工具入口打开只读「记忆柜」面板（或直接对 AI 说「打开记忆柜看看」）；
- **Antigravity**：在插件管理页确认启用 `memory-cabinet`（更新后重载插件），新对话自动带上便签，每轮回复结束自动保存完整问答原文，右侧栏自带只读面板。

---

## 客户端接入说明

- **OpenAI Codex（CLI / 桌面端）**：安装脚本会自动装好 Skill 与 MCP 服务；为了确保 Codex 在任意项目开新对话时都能自觉读取便签，**请把** [adapters/codex/AGENTS.snippet.md](./adapters/codex/AGENTS.snippet.md) 里的 4 条规则追加到 `~/.codex/AGENTS.md` 末尾。详细排障与面板原理见 [adapters/codex/README.md](./adapters/codex/README.md)。
- **Antigravity IDE**：完整插件包（开局读取 + 每轮结束 0 额度保存问答 + 13 个 MCP 工具 + 右侧只读面板），详见 [adapters/antigravity/README.md](./adapters/antigravity/README.md)。
- **Claude Desktop / Cursor / 其他支持本地 MCP（stdio）的工具**：在客户端的 MCP JSON 配置里，把 `command` 设为 `node`，`args` 填展开 `~` 后的完整路径（例如 `["/你的用户目录/.memory-cabinet/runtime/mcp-server.mjs"]`），即可共用同一套记忆库。
- **不支持 MCP 的工具**：直接挂载 [skill/memory-cabinet/](./skill/memory-cabinet/)，通过内置脚本与命令行工作（[skill/README.md](./skill/README.md)）。
- **其他外部工具（如旧版 DSH 接入与面板适配、QQ/微信范围隔离）**：见 [adapters/dsh/README.md](./adapters/dsh/README.md)。

---

## 13 个 MCP 工具与 CLI 速查

| 工具名 | 性质 | 干什么用 |
| :--- | :--- | :--- |
| `memory_boot` | 只读 | 开局读取按可见范围过滤后的 `HOT.md`、有效 `NOW.md`（及可选项目交接卡） |
| `memory_brief` | 只读 | 关键词搜索卡片和便签；若核心层没找到完整匹配，自动翻查跨端完整对话（支持 `scopes` 隔离、`deep` 全量归档与 `includePrivate`） |
| `memory_read_card` | 只读 | 读取单张正式事件卡（`E-...`）全文 |
| `memory_read_conversation` | 只读 | 读取跨端对话命中行号前后的几轮上下文 |
| `memory_audit` | 只读 | 检查字数超没超、有没有失效引用、超 7 天未处理的候选和过期近况 |
| `memory_open_panel` | 只读 | 返回记忆柜概览；在支持的客户端（如 Codex 桌面端 / Antigravity）中打开只读面板，其余端返回文字概览 |
| `memory_propose` | 写候选 | 默认入口：先写进 `CANDIDATES.md` 草稿区（自动防重） |
| `memory_promote` | 写正式 | 把候选批准转正写入 `EVENTS.md`（按需更新 `HOT.md` / `NOW.md`） |
| `memory_reject` | 写候选 | 驳回一条候选并留底，避免不同 AI 以后反复再提 |
| `memory_record` | 写正式 | 直接写正式记忆（1 档需你明确说「记住这个」，2/3 档按规则自动放行） |
| `memory_supersede` | 写正式 | 换新决定并保留旧卡作为历史对照，同步更新便签 |
| `memory_forget` | 删正式 | 删卡并把便签/近况里的引用一起清干净 |
| `memory_archive_now` | 写正式 | 收起过期或做完的近况，可选转存为正式事件卡 |

<details>
<summary>展开查看常用 CLI 命令行（node packages/core/cli.mjs ...）</summary>

```bash
# 一键自检当前记忆库健康状态
node packages/core/cli.mjs audit

# 查记忆（核心卡片没完整命中时会自动查完整对话；加 --deep 搜全量 archive/）
node packages/core/cli.mjs brief 关键词1 关键词2 [--deep] [--limit 5]

# 读取某张事件卡 / 读取命中对话行前后几轮
node packages/core/cli.mjs read-card E-2026-01-01-01
node packages/core/cli.mjs read-chat archive/conversations/antigravity/2026-11/xxx.jsonl --line 12 --radius 4

# 切换写入权限档位
node packages/core/cli.mjs set-autonomy conservative|semi-auto|auto

# 手动全量或增量同步本机 Antigravity 与 Codex 完整问答原文
node packages/core/cli.mjs sync-chats [--reset] [--json]

# 启动只读面板 / 启动 stdio MCP 服务
npm run ui
npm run mcp
```

</details>

---

## Token 开销与性能参考

在一份包含 **5 条长期便签 + 10 张核心事件卡 + 242 份历史档案（31.5 MB，含 1.7 万条 `.jsonl` 记录）** 的真实个人样本库上实测：

| 场景 | 耗时 | 额外 Token 消耗 |
| :--- | :--- | :--- |
| 打开 / 刷新本地只读面板（Antigravity / 浏览器） | ~10–15 ms | **0 tokens**（纯本地读盘；Codex 桌面端内置面板另有沙箱加载开销） |
| 新对话开局自动读取（精简便签约 400 字） | <10 ms | 约 **250–350 tokens**（仅新会话读取一次） |
| Antigravity 每轮回答后增量保存问答原文 | ~10–20 ms | **0 tokens**（纯本地脚本） |
| 几十 MB 历史归档与聊天原文平时常驻 | — | **0 tokens**（平时完全不进对话） |
| 按需全库搜索（含 21 MB `.jsonl`） | ~230 ms | 仅返回命中位置前后短窗口（几百字） |

---

## 目录结构、自动化测试与 FAQ

```text
memory-cabinet/
├── packages/
│   ├── core/            # 引擎核心（解析/加锁写/同步/搜索/检查/CLI） → packages/core/README.md
│   ├── mcp-server/      # 零依赖 stdio MCP 服务（13 工具 + 只读面板资源） → packages/mcp-server/README.md
│   └── ui/              # 共享纯只读界面与本地 HTTP 服务 → packages/ui/README.md
├── adapters/
│   ├── antigravity/     # Antigravity 插件（开局读 + 聊完自动存 + MCP + 侧栏） → adapters/antigravity/README.md
│   ├── codex/           # Codex Skill + MCP 配置 + 规则片段 → adapters/codex/README.md
│   └── dsh/             # DSH 适配与迁移说明 → adapters/dsh/README.md
├── skill/               # 无 MCP 环境通用 Skill 与脚本 → skill/README.md
├── docs/                # GitHub Pages 介绍网页（index.html / skill.md）、面板截图与架构笔记
├── scripts/install.mjs  # 跨端安装与独立运行目录部署脚本（npm run setup）
├── examples/synthetic/  # 100% 虚构的演示库（零个人隐私）
├── test/                # 自动化测试套件
├── 先看这个.md           # 零基础 5 分钟上手手册
└── README.en.md         # English README
```

运行全套 **5 组自动化测试**（`npm test`，共 **44 项**检查）：
- `test/core.test.mjs`（13 组）：空库零打扰、三档权限、隐私隔离、近况过期收起、删卡/换想法联动、大聊天文件分段搜索与上下文截取、跨端无截断对话同步、中文拆词不漏搜、跨目录越权读取拦截、旧版迁移与配置文件子段保护；
- `test/mcp.test.mjs`（4 组）：客户端连接握手、13 个工具完整跑通、`memory_read_conversation` 与异常输入不崩溃；
- `test/ui.test.mjs`（5 组）：纯只读接口、写请求拦截（`405`/`400`）、目录逐字节不变与嵌入客户端面板后的连通测试；
- `adapters/dsh/memory-cabinet-{inject,panel}/test/selftest.mjs`（22 组）：范围隔离、长文本安全截断（不劈坏中文/表情）与只读面板回归。

### 常见问题（FAQ）

**Q1：为什么面板只能看，不能直接在页面上点按钮改记忆？**  
故意分开的。把“看”和“改”隔开，既不用担心手滑点错改坏记忆或暴露本地写接口，又能确保每次写入都走统一的权限检查、防冲突锁和 `audit-log.jsonl` 记录。想改时直接跟 AI 说，或直接用编辑器改 `~/.memory-cabinet/` 里的 Markdown 文件。

**Q2：更新代码并重新运行 `npm run setup` 后，面板没立刻变化？**  
正在运行的客户端进程会把旧脚本留在内存里。完全退出并重开 Codex 桌面端（macOS 按 `Cmd + Q`），或在 Antigravity 插件管理页重载插件，就会切到最新版。

**Q3：以后如何进一步了解底层并发锁、沙箱握手和模块设计？**  
全部技术细节整理在 [docs/architecture.md](./docs/architecture.md) 里，不占首页篇幅。

---

## License

MIT — see [LICENSE](./LICENSE).
