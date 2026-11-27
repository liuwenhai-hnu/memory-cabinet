# Codex 桌面端 / CLI 接入说明

这里提供把《记忆柜》接到 **Codex** 的全部文件，让 Codex 和 Antigravity、DSH 共同读写 `~/.memory-cabinet/`：

1. **一键自动安装**（在仓库根目录运行）：
   ```bash
   node scripts/install.mjs --init-vault --install-runtime --target codex
   ```
   它会自动做三件事：
   - 把零依赖运行时安装到 `~/.memory-cabinet/runtime/`；
   - 把 Skill 复制到 `~/.codex/skills/memory-cabinet/`；
   - 先备份 `~/.codex/config.toml`，再安全追加 `[mcp_servers.memory_cabinet]`（**不会覆盖你原本的 `[memories]` 或其他配置**）。

2. **只读界面**：
   - 支持 MCP Apps UI 资源的客户端可以直接通过 `memory_open_panel` 渲染带内容哈希的 `ui://memory-cabinet/panel-<hash>.html`（`text/html;profile=mcp-app`，兼容别名 `ui://memory-cabinet/panel.html`）；
   - 任何时候你也可以运行 `node ~/.memory-cabinet/runtime/cli.mjs ui` 在本地浏览器打开一模一样的纯只读面板。

> 小提示：如果你本机同时开着 Codex 自带的 `[memories]`，它只存 Codex 自己的会话摘要，和咱们这个跨端《记忆柜》互不冲突。
