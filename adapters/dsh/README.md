# adapters/dsh — DeepSeek Harness (DSH) 适配与搬家指南

本目录包含面向 **DSH** 的升级版双插件与外部聊天通道范围隔离说明，既可独立在 DSH 中使用，也可配合全局 `~/.memory-cabinet/` 实现跨端共享。

---

## 目录内容

```text
adapters/dsh/
├── memory-cabinet-inject/    # 只读注入插件（含 14 项自检）
├── memory-cabinet-panel/     # 侧栏纯只读界面插件（含 8 项自检）
└── bridges/
    ├── qq.md                 # QQ 通道适配与防泄密 scope 配置示例
    └── wechat.md             # 微信通道适配与防泄密 scope 配置示例
```

---

## 相比早期 DSH 原版的 5 项关键修复

1. **可见范围真正隔离**：解析 `HOT.md` 的单标与双标（如 `### U-04｜critical｜all`），并按 `config.scopes` 过滤——外部 QQ / 微信桥接配置 `["all", "critical"]` 时自动过滤 `main` 私有便签；
2. **近况板 `NOW.md` 支持**：自动校验 `review_by: YYYY-MM-DD`（按本地日期判定），过期条目停止注入；
3. **空模板绝对静默**：刚初始化、仅含 `<!-- ... -->` 注释的空记忆库不产生任何注入字符，也不新建 `inject-log.jsonl`；
4. **Emoji 码点安全与卡号不封顶**：按 Unicode 码点截断防止出现半个乱码字符；`EVENTS.md` 支持两位以上序号（`\d{2,}`）并严格按最新在前排序；
5. **配置校验与双布局兼容**：支持 `useGlobalVault: true` / `allowAnyCwd: true` 直接读写 `~/.memory-cabinet/`，同时兼容老工作区的 `<ws>/memory/` 目录；坏配置项逐项告警并安全回落默认值。

---

## 运行自检

```bash
node adapters/dsh/memory-cabinet-inject/test/selftest.mjs
node adapters/dsh/memory-cabinet-panel/test/selftest.mjs
```

---

## 将旧 DSH 记忆无损迁移到跨端《记忆柜》

```bash
node ~/.memory-cabinet/runtime/cli.mjs migrate --from "/path/to/old-dsh-workspace"
```

迁移过程只读源目录、自动跳过或备份目标冲突，并将旧目录下额外的专题档案（如 `CORE.md`、`CONFLICTS.md`、`PRIVATE.md`、`archive/` 等）统一收进 `~/.memory-cabinet/archive/` 妥善保留。
