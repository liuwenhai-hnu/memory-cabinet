# adapters/antigravity — Antigravity IDE 插件包

本目录为 **Antigravity** 提供装好就能用的全套原生记忆体验。运行安装脚本后，完整插件会部署到 `~/.gemini/config/plugins/memory-cabinet/`（自带独立运行的 `runtime/` 副本）。

---

## 插件包结构（`plugin/`）

```text
adapters/antigravity/plugin/
├── plugin.json                     # 插件基本信息与推荐开局问法
├── mcp_config.json                 # 注册 memory-cabinet_memory-cabinet stdio MCP 服务
├── hooks.json                      # 绑定新会话启动与每轮回复结束时的自动触发器
├── hooks/
│   ├── session-start.sh            # Shell 启动包装（补齐常见 Node 安装路径）
│   ├── session-start.mjs           # 新对话自动读取有效便签、近况与项目交接卡
│   ├── stop-sync.sh                # 每轮回复结束后的同步包装脚本
│   └── stop-sync.mjs               # 0 额度增量保存完整问答原文到 archive/conversations/
├── sidecars/panel/
│   ├── sidecar.json                # 声明右侧边栏（SIDECAR_UI_ENTRYPOINT_AUX_PANE）只读面板
│   └── start-panel.sh              # 启动共享的纯只读本地页面服务 ui-server.mjs
├── rules/AGENTS.md                 # 跨对话轻量规则（不瞎猜回忆、读写先分清、不泄隐私）
└── skills/memory-cabinet/SKILL.md  # Antigravity 专用工具用法与说明索引
```

---

## 装好后自动获得 3 样能力

1. **新对话自动想起重点（`SessionStart` Hook）+ 聊完自动存原文（`Stop` Hook）**  
   每次在 Antigravity 开启新会话时，`session-start.mjs` 会自动把 `["all", "main", "critical"]` 范围的长期便签、还在有效期内的短期近况以及当前项目交接卡带给 AI（如果记忆柜还是空的，就完全不输出废话、也不乱建日志）。每次回复结束停下来时，`stop-sync.mjs` 会自动把刚聊的完整问答原文（剔除工具刷屏和思考过程）0 额度存进 `~/.memory-cabinet/archive/conversations/`。
2. **12 个 MCP 工具随时查、按规矩改**  
   通过 `mcp_config.json` 提供搜索、读原文、写候选、点头转正、更新旧决定与彻底删干净等全套工具。
3. **右侧栏纯只读面板（Sidecar）**  
   由 Antigravity 自动拉起本地 `127.0.0.1` 只读服务，随时在右侧边栏查看所有便签、事件卡和检查记录，面板只能看不能改，不用担心手滑点坏数据。

---

## 安装与更新

在仓库根目录执行：

```bash
node scripts/install.mjs --init-vault --install-runtime --target antigravity
```

> **生效提示**：安装脚本**不会改动**你原有的 `~/.gemini/config/config.json`；装完后去 Antigravity 插件管理页确认启用 `memory-cabinet` 就能用。以后修改源码并重新同步 `runtime` 后，在插件管理页重载一下插件（或重启 Antigravity），后台运行的面板和 MCP 进程就会切到最新版。
