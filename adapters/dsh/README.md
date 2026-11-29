# adapters/dsh — DeepSeek Harness (DSH) 适配与搬家指南

本目录包含面向 **DSH** 的升级版双插件与外部聊天机器人范围隔离说明，既能单独在 DSH 里用，也可以指向全局 `~/.memory-cabinet/` 实现三端互通。

---

## 目录内容

```text
adapters/dsh/
├── memory-cabinet-inject/    # 开局只读注入插件（含 14 项自检）
├── memory-cabinet-panel/     # 侧栏纯只读界面插件（含 8 项自检）
└── bridges/
    ├── qq.md                 # QQ 通道适配与防串台 scope 配置示例
    └── wechat.md             # 微信通道适配与防串台 scope 配置示例
```

---

## 相比早期 DSH 原版的 5 项关键修复

1. **可见范围真正隔离**：完整识别 `HOT.md` 的单标和双标（比如 `### U-04｜critical｜all`），按 `config.scopes` 精确过滤——外部 QQ / 微信配置 `["all", "critical"]` 时自动过滤掉标有 `main` 的私人便签，不公私串台；
2. **支持短期近况板 `NOW.md`**：按本机日期校验 `review_by: YYYY-MM-DD`，过期的近况自动停止注入；
3. **空房间绝对安静**：刚建好的记忆库如果只有注释模板、没有真实条目，既不注入多余字符，也不新建无用的 `inject-log.jsonl`；
4. **修好表情符号截断乱码与卡号上限**：按完整字符截断摘要，不会把一个 emoji 从中间劈开变成乱码；`EVENTS.md` 支持两位以上编号（如 `-100`），并严格把最新卡片排在最前；
5. **双布局兼容与配置容错**：支持 `useGlobalVault: true` / `allowAnyCwd: true` 直接共用 `~/.memory-cabinet/`，也兼容老工作区的 `<ws>/memory/` 目录；如果某条配置填错了，会逐项提示并自动退回安全的默认值。

---

## 运行自检

```bash
node adapters/dsh/memory-cabinet-inject/test/selftest.mjs
node adapters/dsh/memory-cabinet-panel/test/selftest.mjs
```

---

## 将旧 DSH 记忆无损搬家到跨端《记忆柜》

```bash
node ~/.memory-cabinet/runtime/cli.mjs migrate --from "/path/to/old-dsh-workspace"
```

搬家过程只读旧目录、不会破坏原件；如果目标目录已经有真实文件，会跳过或备份冲突（加 `--force` 强行覆盖前也会先存 `.bak` 备份），并把旧目录下额外的专题文档（如 `CORE.md`、`CONFLICTS.md`、`PRIVATE.md`、`archive/` 等）原样收进 `~/.memory-cabinet/archive/` 妥善保留。
