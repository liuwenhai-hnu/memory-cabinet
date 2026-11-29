export const DEFAULT_CONFIG = {
  version: 1,
  autonomy: 'conservative',
  maxHotChars: 3000,
  maxNowChars: 800,
  maxHandoffChars: 700,
  candidateStaleDays: 7,
  defaultNowDays: 14,
};

export const TEMPLATE_HOT = `# 便签（热记忆）

> 每次对话默认只看这一小份。只写稳定结论和卡号指针，详细经过放 EVENTS.md。
> 格式：\`### 编号｜可见范围｜refs: 事件卡号\`（\`refs:\` 可选，绑定后删卡可自动清理）。
> 可见范围只能是：\`all\`（所有端与子代理可见）/ \`main\`（仅本人主对话可见）/ \`critical\`（关键规则，全端可见）。
> 下面是空房间占位注释，写下真实内容前不会作为噪声注入；填好请保留真实条目、删掉对应示例注释。

### U-01｜all
<!-- 一句话：你长期在做什么、当前主线目标是什么。 -->

### U-02｜all
<!-- 称呼、设备环境与交流偏好（例如：少堆术语、先给结论再展开、有不同意见直说）。 -->

### M-01｜main
<!-- 记忆规矩：EVENTS.md 是事实权威，HOT.md 是摘要；不确定的进 CANDIDATES.md 等你点头；删卡同步清便签。 -->
`;

export const TEMPLATE_NOW = `# 近况板（短期状态）

> 放这几周在忙的事、短期开关或阶段重心。每条带 \`review_by: YYYY-MM-DD\` 保质期，过期会自动提醒归档或续期，避免半年后 AI 还问旧事。
> 格式：\`### N-01｜review_by: 2026-12-31｜refs: E-2026-11-26-01\`（\`refs:\` 可选）。

### N-01｜review_by: 2099-12-31
<!-- 示例占位：写你最近 2 周在忙的事（例如：正在备考期末 / 在做某个项目）。未填写前不会注入上下文。 -->
`;

export const TEMPLATE_EVENTS = `# 事件卡

> 事实的权威来源。一条一件事，带时间、出处、来源端和结论；便签里的结论建议绑定对应卡号。

<!--
## E-年-月-日-01｜一句话标题
- 时间：YYYY-MM-DD HH:MM
- 出处：对话记录
- 来源端：antigravity
- 标签：偏好, 学习
- 状态：active
- 事实：具体发生了什么、决定了什么。
- 结论指针：U-01
-->

## 格式约定
- 卡号：\`E-YYYY-MM-DD-NN\`（支持两位及以上序号，如 \`01\`、\`100\`）
- 必填：时间、出处、事实
- 不确定的事不写进事实；推翻旧结论可用 \`supersede\` 保留历史轨迹
`;

export const TEMPLATE_CANDIDATES = `# 候选区

> AI 发现可能值得长期记住、但还没经过你点头的观察，先放这里；超过 7 天未裁决会自动提醒。

| 编号 | 日期 | 观察到什么 | 来源 | 建议层 | 建议 | 状态 |
|---|---|---|---|---|---|---|

规则：
- 值得进候选：稳定的偏好习惯、重要决定、长期目标或想法转变。
- 不进候选：一次性情绪、当天状态、玩笑玩梗、模型的猜测、代码里能直接查到的事实。
- 裁决后状态写「已晋升 E-...」或「已驳回（原因）」，保留记录防止别的 AI 重复提议。
`;

export const TEMPLATE_HANDOFF = `# 项目交接卡（可选，放在具体项目目录下）

> 用于多轮切换 AI 或跨工具续接同一个项目；个人长期记忆请放全局 ~/.memory-cabinet/。

## 下一步（谁拍板）
<!-- - 等用户：... -->
<!-- - 可自行推进：... -->

## 卡外说明
<!-- 本卡写完之后的新口头约定以最新对话为准。 -->
`;

export const TEMPLATE_VAULT_GITIGNORE = `# 强烈建议不要把个人记忆推上公开 Git 仓库
*
!.gitignore
!MIGRATION.md
!README.md
`;

export const TEMPLATE_MIGRATION = `# 从旧版 DSH 记忆搬家到跨端记忆柜

如果你以前在 DSH 工作区的 \`memory/\` 目录里已经攒下了真实的 \`HOT.md\`、\`EVENTS.md\`、\`CANDIDATES.md\`，可以一键安全搬进来：

\`\`\`bash
node ~/.memory-cabinet/runtime/cli.mjs migrate --from "/你的旧DSH工作区路径"
\`\`\`

说明：
1. 支持自动识别 \`<旧目录>/HOT.md\` 或 \`<旧目录>/memory/HOT.md\`；
2. 迁移前若目标目录已有非占位文件，会自动先做 \`.bak\` 备份；
3. 迁移后会自动跑一次健康巡检（\`audit\`），提示便签指针或超期候选是否需要整理。
`;

export const TEMPLATE_VAULT_README = `# 我的跨端记忆柜（Memory Cabinet）

> **Own the state, rent the intelligence.**  
> 这是放在你本机用户目录（默认 \`~/.memory-cabinet/\`）下的**唯一个人记忆库**，由 **Antigravity**、**OpenAI Codex**、**DeepSeek Harness (DSH)** 和本地命令行共用读写。换任何代码项目、换任何 AI 工具，你的偏好、重要决定和历史记忆都不会丢。

---

## 一、五层目录与文件分工

| 文件 / 目录 | 这一层放什么 | 是否自动带进新对话 | 特点 |
| :--- | :--- | :--- | :--- |
| \`HOT.md\` | **长期便签**：最核心的个人偏好、方向与边界 | 每次开新对话轻量带入（约 300–800 tokens） | 带 \`all / main / critical\` 可见范围，以及可选的事件卡编号 \`refs: E-...\` |
| \`NOW.md\` | **短期近况**：这两周在忙的事或阶段重点 | 只带入还没过期的条目 | 每条带复核日期 \`review_by: YYYY-MM-DD\`，过期自动停止发给 AI 并提醒整理 |
| \`EVENTS.md\` | **正式事件卡**：重要决定、经历与来龙去脉的总账本 | 不全量塞进对话，查旧事时按关键词搜 | 最准确的依据；改主意用 \`supersede\` 替代时会保留旧卡对照 |
| \`CANDIDATES.md\` | **待确认候选区**：AI 观察到但还没经过你同意的事 | 不自动带入 | 超过 7 天没处理会提醒；拒绝过的条目会留底，免得 AI 反复再提 |
| \`archive/\` | **历史档案库**：专题文档、旧平台备份，以及自动保存的跨端完整问答原文（\`archive/conversations/\`） | **平时 0 token 不进对话** | 查卡片没找到时自动翻查对话原文；开启 \`deep\` 可搜全量 \`.md\` / \`.txt\` / \`.jsonl\`，默认跳过私密档案 |
| 项目内 \`S0_HANDOFF.md\` | **项目交接卡**（可选，留在具体代码目录里） | 只在对应项目里带入两小节 | 跟具体项目走，不串进个人记忆 |

其他辅助文件：
- \`config.json\`：记忆柜字数上限与写入权限设置；
- \`logs/inject-log.jsonl\` 与 \`logs/audit-log.jsonl\`：每次开局读取和修改记忆的流水记录；
- \`runtime/\`：不靠任何第三方库的独立运行程序（含统一命令行与 MCP 服务）。

---

## 二、三档写入权限（默认第 1 档保守试用）

在 \`config.json\` 的 \`autonomy\` 字段（或运行 \`set-autonomy\`）控制 AI 有多大权限修改你的记忆库：

| 档位 | 配置值 | 写进候选区 (\`CANDIDATES.md\`) | 写 \`EVENTS.md\` / \`NOW.md\` | 改写 \`HOT.md\` 便签 | 删卡 / 替代旧卡 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **第 1 档（默认）** | \`conservative\` | 允许 | 需你明确同意 | 需你明确同意 | 必须你明确同意 |
| **第 2 档** | \`semi-auto\` | 允许 | 自动写入 | 仍需你同意 | 必须你明确同意 |
| **第 3 档** | \`auto\` | 允许 | 自动写入 | 自动写入 | 必须你明确同意 |

---

## 三、12 个跨端 MCP 工具速查

接入 \`memory_cabinet\` MCP 后，Antigravity 和 Codex 都通过同一套工具读写：
- **只读查看**：\`memory_boot\`（开局读便签与近况）、\`memory_brief\`（按关键词搜卡片或深入翻查档案）、\`memory_read_card\`（读单张事件卡原文）、\`memory_audit\`（健康检查）、\`memory_open_panel\`（打开只读面板）；
- **候选流程**：\`memory_propose\`（放进候选区，自动防重）、\`memory_promote\`（你点头后转正写进正式记忆）、\`memory_reject\`（驳回留底）；
- **直接管理**：\`memory_record\`（你明确说「记住这个」时直接写）、\`memory_supersede\`（换新决定同时留住旧卡做对照）、\`memory_forget\`（删掉事件卡并把关联便签一起清干净）、\`memory_archive_now\`（收起过期或做完的近况）。

---

## 四、常用本地命令（不连网，纯本地运行）

\`\`\`bash
# 1. 健康检查（查字数有没有超、有没有失效引用、久未处理的候选和过期近况）
node ~/.memory-cabinet/runtime/cli.mjs audit

# 2. 按关键词查旧事（加 --deep 可翻查 archive/ 里的 .md/.txt/.jsonl）
node ~/.memory-cabinet/runtime/cli.mjs brief "关键词" --deep

# 3. 启动纯只读本地网页面板（仅限本机打开，后台拒绝一切修改请求）
node ~/.memory-cabinet/runtime/cli.mjs --help
node ~/.memory-cabinet/runtime/ui-server.mjs

# 4. 切换写入权限档位
node ~/.memory-cabinet/runtime/cli.mjs set-autonomy conservative

# 5. 从旧版 DSH memory/ 无损搬家，或同步本机 Antigravity/Codex 完整问答
node ~/.memory-cabinet/runtime/cli.mjs migrate --from "/path/to/old-dsh-workspace"
node ~/.memory-cabinet/runtime/cli.mjs sync-chats --json
\`\`\`

---

## 五、只读安全与隐私边界

1. **面板只能看、改不坏**：网页版面板、Antigravity 右侧面板与 Codex 左侧栏面板**全部只读**，没法从界面上改数据；所有写入都得走工具或编辑器，且写入前会先加防冲突锁（\`.cabinet.lock\`）、先写临时文件再整体替换，多个 AI 同时保存也不会把文件写坏。
2. **私密档案默认跳过**：\`archive/\` 下的 \`PRIVATE.md\` 与 \`MEDS.md\` 默认不会被常规搜索或 \`deep\` 翻查搜出来，只有主对话确实聊到相关话题、显式开启 \`includePrivate: true\` 时才会读取。
3. **可见范围隔离**：QQ / 微信 / 子代理等外部通道请只传入 \`scopes: ["all", "critical"]\`，自动屏蔽标有 \`main\` 的私人便签。
4. **严禁传上公开仓库**：这个文件夹里放着你的个人记忆，自带 \`.gitignore\` 屏蔽；公开开源项目只放引擎代码和虚构示例。
`;
