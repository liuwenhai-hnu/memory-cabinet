# adapters/codex — OpenAI Codex 桌面端 / CLI 接入指南

本目录把《记忆柜》接入 **OpenAI Codex**（CLI 与桌面端 App），让 Codex 和 Antigravity 共用你电脑上同一份 `~/.memory-cabinet/`。

---

## 包含文件

- `skills/memory-cabinet/SKILL.md`：Codex 专用使用指引；
- `config.mcp.example.toml`：`[mcp_servers.memory_cabinet]` 标准配置片段；
- `AGENTS.snippet.md`：建议追加到 `~/.codex/AGENTS.md` 末尾的 4 条全局协作用语。

---

## 安装步骤

1. 在仓库根目录运行一键安装（也可单独指定 `--target codex`）：
   ```bash
   npm run setup
   # 或：node scripts/install.mjs --init-vault --install-runtime --target codex
   ```
   脚本会自动部署无依赖运行时到 `~/.memory-cabinet/runtime/`、复制 Skill 到 `~/.codex/skills/memory-cabinet/`，并先将原 `~/.codex/config.toml` 备份为 `.bak.memory-cabinet`，再添加或更新 `[mcp_servers.memory_cabinet]`（**不会写重，也不会覆盖你原有的 `[memories]` 或自定义的 `.env` 等子段**）。
2. **让 Codex 每轮稳定遵守规矩（推荐）**：把 [AGENTS.snippet.md](./AGENTS.snippet.md) 中的 4 条规则追加到 `~/.codex/AGENTS.md` 末尾。

---

## 验证与常见排障

```bash
# 确认 memory_cabinet MCP 已启用
codex mcp list
```

- **更新代码后桌面端没变化 / 面板偶然超时**：Codex 桌面端常驻的 `mcp-server.mjs` 子进程会在内存里保留旧代码。同步新版后请 **`Cmd + Q` 完全退出并重开 Codex**（若重启恢复旧标签页时偶发超时，点击页面「重试」即可）。
- **任何浏览器同样可读**：`node ~/.memory-cabinet/runtime/ui-server.mjs`。

*(Codex Desktop MCP Apps 沙箱握手与防缓存设计见 [docs/architecture.md](../../docs/architecture.md)。)*
