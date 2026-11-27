# packages/core — 记忆柜核心引擎与 CLI

本目录是整个《记忆柜》的唯一底层引擎，全部代码仅使用 Node.js 18+ 原生内置模块，无任何第三方依赖。

---

## 模块结构（按职责分层）

```text
packages/core/
├── cli.mjs                  # 统一命令行入口（init / boot / brief / audit / record / migrate 等）
└── src/
    ├── index.mjs            # 对外统一导出入口
    ├── paths.mjs            # 记忆库目录解析与路径脱敏（防暴露本机用户名）
    ├── fs-utils.mjs         # 排他写锁 (.cabinet.lock)、原子重命名写、码点安全截断、JSONL 轮转
    ├── config.mjs           # config.json 校验与默认配置兜底
    ├── templates.mjs        # 初始空房间模板（HOT/NOW/EVENTS/CANDIDATES/MIGRATION/README）
    ├── parser.mjs           # 五层 Markdown + JSONL 解析器（支持双 scope、两位以上卡号、旧 DSH 格式）
    ├── inject.mjs           # 开局上下文注入器（scope 过滤 + 到期近况剔除 + 空库静默零日志）
    ├── search.mjs           # 卡片级中英混合检索与 archive/ 深搜（含 .jsonl 行级预筛与私密隔离）
    ├── audit.mjs            # 跨文件一致性巡检（字数预算、悬空 refs、悬空替代链、超期候选）
    ├── overview.mjs         # 纯只读快照汇总（含 archive/ 归档库分类统计与多词搜索）
    ├── ops.mjs              # 写入/迁移操作统一聚合转发入口
    └── ops/
        ├── helpers.mjs      # ID 递增、表格/小节安全替换、防注入清洗、权限闸门、HOT/NOW 槽位更新
        ├── vault-init.mjs   # initVault（空房间初始化）与 setAutonomyTier（三档权限切换）
        ├── candidates.mjs   # 候选区闭环：proposeCandidate（防重）、promoteCandidate、rejectCandidate
        ├── records.mjs      # 正式记忆管理：directRecord、forgetMemory（级联清便签）、supersedeCard、archiveExpiredNow
        └── migrate.mjs      # migrateFromDsh（旧 DSH 无损搬家 + 自动 .bak 备份 + archive/dsh-legacy 留档）
```

---

## 核心机制说明

1. **目录与布局解析（`paths.mjs`）**
   - 解析顺序：`--root` / 工具显式入参 → `MEMORY_CABINET_HOME` → 默认 `~/.memory-cabinet/`；
   - 同时自动兼容直接布局（`<root>/HOT.md`）与旧 DSH 工作区布局（`<root>/memory/HOT.md`）。

2. **并发锁与原子写（`fs-utils.mjs`）**
   - 任何写入先抢占 `<vault>/.cabinet.lock` 排他锁（携带进程 `pid` + 唯一归属令牌），并在退出时只删除自己持有的锁；超过一定时间的陈旧僵尸锁可自动恢复；
   - 文件落盘全部通过「先写同目录 `.tmp` 临时文件，再原子重命名覆盖」完成，避免多端并发写半截损坏 Markdown。

3. **写操作依赖秩序（`src/ops/`）**
   - 严格保持单向依赖：`helpers.mjs` ← `vault-init.mjs` / `candidates.mjs` / `records.mjs` ← `migrate.mjs` ← `ops.mjs`；
   - 晋升与直写时**先写入权威的 `EVENTS.md`，再更新 `HOT.md` / `NOW.md`**，杜绝异常中断后产生悬空引用；
   - 删除记忆（`forgetMemory`）自动联动删除 `HOT.md` / `NOW.md` 中绑定该卡的 `refs:`（并兼容清理旧 DSH 仅靠 `结论指针` 独占关联的便签）；
   - 替代旧卡（`supersedeCard`）遇到多卡共用的合并便签且未显式提供 `hotSummary` 时，只更新 `refs:` 指针、保留原有合并正文并发出提示。

4. **检索与私密隔离（`search.mjs`）**
   - 默认仅检索 `HOT.md`、`NOW.md`、`EVENTS.md`、`CANDIDATES.md`（跳过已标「已被替代」的历史旧卡，传 `includeSuperseded: true` 可追溯）；
   - 开启 `deep: true` 后会下潜扫描 `archive/` 下的 `.md`、`.txt` 与聊天/索引 `.jsonl`（跳过根目录 `README.md` 与运行日志），并返回真实行号；
   - 默认跳过 `PRIVATE.md` 与 `MEDS.md` 等私密归档文件，仅在明确传入 `includePrivate: true` 时纳入检索。

5. **常用 CLI 用法**
   - 查看完整命令：`node packages/core/cli.mjs --help`
   - 健康巡检：`node packages/core/cli.mjs audit`
   - 全库深搜：`node packages/core/cli.mjs brief "关键词" --deep`
