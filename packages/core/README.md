# packages/core — 记忆柜核心引擎与 CLI

本目录是整个《记忆柜》的唯一底层引擎，全部代码只用到 Node.js 18+ 系统自带模块，没有任何第三方依赖。

---

## 模块结构（按职责分层）

```text
packages/core/
├── cli.mjs                  # 统一命令行入口（init / boot / brief / audit / record / migrate 等）
└── src/
    ├── index.mjs            # 对外统一导出入口
    ├── paths.mjs            # 记忆库目录定位与路径脱敏（避免把本机用户名写进公共输出）
    ├── fs-utils.mjs         # 防冲突写锁 (.cabinet.lock)、安全替换写、安全截断、日志轮转
    ├── config.mjs           # config.json 校验与默认配置兜底
    ├── templates.mjs        # 初始空房间模板（HOT/NOW/EVENTS/CANDIDATES/MIGRATION/README）
    ├── parser.mjs           # 五层 Markdown + JSONL 解析器（支持双 scope、两位以上卡号、旧 DSH 格式）
    ├── sync.mjs             # Antigravity / Codex 完整问答原文 0 额度增量同步（剥离代码与思考过程）
    ├── inject.mjs           # 开局上下文导出（按 scope 过滤 + 跳过过期近况 + 空库静默零日志）
    ├── search.mjs           # 卡片级中英混合检索与 archive/ 深入翻查（含 .jsonl 行级预筛与私密隔离）
    ├── audit.mjs            # 跨文件一致性检查（字数上限、失效引用、失效替代链、久未处理的候选）
    ├── overview.mjs         # 纯只读快照汇总（含 archive/ 归档库分类统计与多词搜索）
    ├── ops.mjs              # 写入/迁移操作统一转发入口
    └── ops/
        ├── helpers.mjs      # 编号递增、表格/小节安全替换、防注入清洗、权限门禁、便签/近况更新
        ├── vault-init.mjs   # initVault（空房间初始化）与 setAutonomyTier（三档权限切换）
        ├── candidates.mjs   # 候选区流程：proposeCandidate（防重）、promoteCandidate、rejectCandidate
        ├── records.mjs      # 正式记忆管理：directRecord、forgetMemory（同步清便签）、supersedeCard、archiveExpiredNow
        └── migrate.mjs      # migrateFromDsh（旧 DSH 无损搬家 + 自动 .bak 备份 + archive/dsh-legacy 留档）
```

---

## 核心机制说明

1. **目录去哪找（`paths.mjs`）**
   - 优先级顺序：`--root` / 工具直接传入的路径 → 环境变量 `MEMORY_CABINET_HOME` → 默认 `~/.memory-cabinet/`；
   - 同时自动兼容直接布局（`<root>/HOT.md`）与旧 DSH 工作区布局（`<root>/memory/HOT.md`）。

2. **多个 AI 同时写怎么防止撞车（`fs-utils.mjs`）**
   - 任何写入前都会先抢占 `<vault>/.cabinet.lock` 防冲突锁（带有进程 `pid` 和随机令牌），写完只删自己手上的那把锁；如果某个进程意外崩溃留下超过时限的旧锁，后续写入会自动清理恢复；
   - 写入文件时不直接覆盖原文件，而是先写进同目录 `.tmp` 临时文件、再用系统重命名整体替换，避免两个 AI 同时写或写到一半断电把 Markdown 弄坏。

3. **先写总账本，再改便签（`src/ops/`）**
   - 模块间严格保持单向依赖：`helpers.mjs` ← `vault-init.mjs` / `candidates.mjs` / `records.mjs` ← `migrate.mjs` ← `ops.mjs`；
   - 批准候选或直接记事时，**一定先写入总账本 `EVENTS.md`，再更新 `HOT.md` / `NOW.md`**，防止中途出错留下只有便签没有事件卡的悬空引用；
   - 删卡（`forgetMemory`）时，因为同一件事往往在 `EVENTS.md` 和便签里各存了一份，程序会顺手把 `HOT.md` / `NOW.md` 里绑定的 `refs:` 引用（并兼容清理旧 DSH 只靠 `结论指针` 单独关联的便签）一起删掉，不留残留；
   - 替代旧卡（`supersedeCard`）遇到多张卡共用的合并便签、且你没重新给新摘要时，只会替换里面的旧编号 `refs:`，不误覆盖整段正文，并给出明确提示。

4. **怎么查旧账又不漏隐私（`search.mjs`）**
   - 平时只搜索当前四份核心文件（`HOT.md`、`NOW.md`、`EVENTS.md`、`CANDIDATES.md`），默认跳过已标「已被替代」的历史旧卡（需要回看旧思路时传 `includeSuperseded: true` 即可）；
   - 开启 `deep: true` 后才会翻找 `archive/` 下的 `.md`、`.txt` 与聊天/索引 `.jsonl`（跳过根目录 `README.md` 与运行日志），先在本地用程序筛选出命中的行和真实行号再返给 AI；
   - 默认跳过 `PRIVATE.md` 与 `MEDS.md` 等敏感档案，只有明确传入 `includePrivate: true` 时才会纳入搜索。

5. **常用 CLI 用法**
   - 查看完整命令：`node packages/core/cli.mjs --help`
   - 健康检查：`node packages/core/cli.mjs audit`
   - 全库深入搜索：`node packages/core/cli.mjs brief "关键词" --deep`
