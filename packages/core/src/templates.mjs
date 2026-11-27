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
