# adapters/antigravity — Antigravity IDE 插件包

本目录为 **Antigravity** 提供开箱即用的完整原生记忆体验，安装后部署到 `~/.gemini/config/plugins/memory-cabinet/`（附带独立自包含 `runtime/` 副本）。

---

## 插件包结构（`plugin/`）

```text
adapters/antigravity/plugin/
├── plugin.json                     # 插件元数据与推荐开局提示词
├── mcp_config.json                 # 注册 memory-cabinet_memory-cabinet stdio MCP 服务
├── hooks.json                      # 绑定 SessionStart 生命周期 Hook
├── hooks/
│   ├── session-start.sh            # Shell 启动包装（补齐常见 Node 安装路径）
│   └── session-start.mjs           # 新对话静默注入 HOT.md + NOW.md + S0_HANDOFF.md
├── sidecars/panel/
│   ├── sidecar.json                # 声明右侧辅屏（SIDECAR_UI_ENTRYPOINT_AUX_PANE）只读面板
│   └── start-panel.sh              # 拉起共享纯只读 ui-server.mjs
├── rules/AGENTS.md                 # 跨对话轻量规范（不臆测回忆、读写分离、不泄隐私）
└── skills/memory-cabinet/SKILL.md  # Antigravity 专用工具调度与说明索引
```

---

## 工作方式

1. **开局自动想起（`SessionStart` Hook）**  
   每次在 Antigravity 开启新会话时，`session-start.mjs` 自动注入 `["all", "main", "critical"]` 范围的便签、有效期内的近况和可选项目交接卡。如果记忆柜为空或仅含注释模板，Hook **完全静默输出空、不写入注入日志**。
2. **12 个 MCP 工具实时读写**  
   通过 `mcp_config.json` 提供全套检索、候选提议、点头晋升、迭代与级联遗忘工具。
3. **右侧栏纯只读面板（Sidecar）**  
   由 Antigravity 按 `sidecar.json` 自动拉起本地 `127.0.0.1` 只读服务，随时在右侧边栏查看当前状态，不会因界面点击篡改数据。

---

## 安装与更新

在仓库根目录执行：

```bash
node scripts/install.mjs --init-vault --install-runtime --target antigravity
```

> **生效提示**：安装脚本**不改动** `~/.gemini/config/config.json`；装完后在插件管理页确认启用 `memory-cabinet` 即可。更新源码并重新同步 `runtime` 后，在插件面板重载插件（或重启 Antigravity）即可让正在后台运行的 Sidecar 与 MCP 进程切换至最新版本。
