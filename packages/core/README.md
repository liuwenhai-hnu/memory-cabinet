# packages/core — 记忆柜核心引擎与 CLI

本目录是整个《记忆柜》的唯一底层引擎，全部代码只使用 Node.js 18+ 原生内置模块，无任何第三方依赖。

---

## 最小调用示例

```js
import { buildInjectPayload, proposeCandidate, searchVault } from './src/index.mjs';

const boot = buildInjectPayload({ vaultRoot: './examples/synthetic', log: false });
const hits = searchVault('./examples/synthetic', { keywords: ['知识库'] });
proposeCandidate('./examples/synthetic', { observation: '偏好先看示例再看原理', targetLayer: 'HOT' });
```

---

## 模块结构

```text
packages/core/
├── cli.mjs                  # 统一命令行入口（init / boot / brief / read-chat / sync-chats / audit 等）
└── src/
    ├── index.mjs            # 对外统一导出入口
    ├── paths.mjs            # 目录定位与路径脱敏（避免暴露本机用户名）
    ├── fs-utils.mjs         # 防冲突写锁 (.cabinet.lock)、安全替换写、安全截断、日志轮转
    ├── config.mjs           # config.json 校验与默认配置兜底
    ├── templates.mjs        # 初始空房间模板与内置说明书模板
    ├── parser.mjs           # 五层 Markdown + JSONL 解析器（双 scope、两位以上卡号、旧格式兼容）
    ├── sync.mjs             # Antigravity / Codex 完整问答原文 0 额度增量同步
    ├── inject.mjs           # 开局上下文导出（按 scope 过滤 + 跳过过期近况 + 空库静默零日志）
    ├── search.mjs           # 流式搜索、滑窗摘要、跨端对话自动回搜与 readConversationLines 行读
    ├── audit.mjs            # 跨文件一致性检查（字数上限、失效引用、久未处理候选、过期近况）
    ├── overview.mjs         # 纯只读快照汇总（含归档分类体积统计）
    └── ops/                 # 写入与迁移操作模块（helpers / vault-init / candidates / records / migrate）
```

---

## 核心行为说明

1. **目录定位（`paths.mjs`）**：优先级为 `--root` 参数 → 环境变量 `MEMORY_CABINET_HOME` → 默认 `~/.memory-cabinet/`；同时兼容直接布局与 `<root>/memory/` 旧工作区布局。
2. **检索与隐私隔离（`search.mjs`）**：
   - 平时搜索 `HOT.md`、`NOW.md`、`EVENTS.md`、`CANDIDATES.md`（支持按 `scopes` 过滤 `main` 便签）；
   - 当 `deep: false` 且核心层没有命中覆盖全部查询词的结果时（且 `scopes` 包含 `main`），会自动继续流式搜索 `archive/conversations/*.jsonl`，并返回关键词前后上下文窗口；
   - 开启 `deep: true` 会全量扫描 `archive/`（跳过运行日志与默认隐藏的 `PRIVATE.md` 等敏感文件，除非显式传 `includePrivate: true`）；
   - `readConversationLines` 仅允许只读打开 `archive/conversations/` 内的 `.jsonl` 文件。
3. **底层锁策略、原子替换顺序与模块依赖图**：详见 [docs/architecture.md](../../docs/architecture.md)。

---

## 常用 CLI

```bash
node packages/core/cli.mjs --help
node packages/core/cli.mjs audit
node packages/core/cli.mjs brief "关键词" [--deep]
node packages/core/cli.mjs read-chat archive/conversations/antigravity/2026-11/xxx.jsonl --line 10
node packages/core/cli.mjs sync-chats [--reset] [--json]
```
