# adapters/codex — OpenAI Codex 桌面端 / CLI 接入指南

本目录负责把《记忆柜》接入 **OpenAI Codex**（命令行 CLI 与桌面端 App），让 Codex 和 Antigravity、DSH 实时读写你电脑上同一份 `~/.memory-cabinet/`。

---

## 包含文件

- `skills/memory-cabinet/SKILL.md`：Codex 专用说明，告诉它该优先调哪些记忆工具、什么操作必须先问你；
- `config.mcp.example.toml`：标准的 `[mcp_servers.memory_cabinet]` 配置片段示例；
- `AGENTS.snippet.md`：建议粘到 `~/.codex/AGENTS.md` 末尾的 4 条简短约定。

---

## 安装步骤

### 1. 一键装好 Skill 并接上 MCP

在仓库根目录运行：

```bash
node scripts/install.mjs --init-vault --install-runtime --target codex
```

安装脚本会自动完成三件事：
1. 如果本机还没部署运行时，自动同步无依赖程序到 `~/.memory-cabinet/runtime/`；
2. 复制 Skill 到 `~/.codex/skills/memory-cabinet/`；
3. 先把原有的 `~/.codex/config.toml` 备份成 `~/.codex/config.toml.bak.memory-cabinet`，再自动补上或更新 `[mcp_servers.memory_cabinet]`（重复运行不会写重，也绝不覆盖你原有的 `[memories]` 或其他服务配置）。

### 2. 让 Codex 每轮稳定遵守记忆柜规矩（强烈推荐）

Codex 的 Skill 默认按需触发，有时聊起代码不一定次次自己先查记忆。为了确保它在**任意文件夹开新对话**时都自觉做到“先查后说、未同意只写候选、删卡清干净”，建议把 [AGENTS.snippet.md](./AGENTS.snippet.md) 里的 4 条规则追加到 `~/.codex/AGENTS.md` 末尾（改之前记得留份 `.bak` 备份）。

> 说明：如果你同时开着 Codex 自带的 `[memories]`，它只存 Codex 自己的会话摘要，和跨端《记忆柜》互相独立、互不打架。

---

## Codex 桌面端左侧栏入口的原理与实现

本项目的 MCP 服务已完整对接 Codex Desktop 的 **MCP Apps** 协议：
- **左侧栏入口声明**：服务端完整握手 `2025-11-25` MCP 版本；`memory_open_panel` 带有 `_meta['openai/ui'] = { entrypoints: [{ type: 'global' }] }`、只读注解以及亮/暗双色 20×20 SVG 图标，资源格式为 `text/html;profile=mcp-app`，重启 Codex 后就能直接作为左侧栏按钮打开。
- **为什么不会首屏卡 5 秒超时**：早期传统同步 `<script>` 会在双层沙箱 `iframe` 还没连接完时抢先发包，导致首包石沉大海。现在改用 `<script type="module">`，并用每 500ms 自动温和重试（最多 8 次、收到回应即停）的 `ui/initialize` → `ui/notifications/initialized` 握手，稳稳接通宿主的主题同步与 `tools/call` 实时刷新。
- **为什么升级后不会卡旧缓存**：面板地址使用带 12 位模板内容哈希的 `ui://memory-cabinet/panel-<hash>.html`（同时保留 `ui://memory-cabinet/panel.html` 别名），前端代码每次改完重新打包，客户端都能拿到最新版。

---

## 验证与常见排障

```bash
# 确认 memory_cabinet MCP 已启用
codex mcp list
```

- **改了代码并同步 `runtime` 后，桌面端还没变 / 偶发超时**：Codex 桌面端常驻的 `mcp-server.mjs` 子进程会在内存里留着旧代码，且冷启动 MCP 线程需要两三秒。同步新版 `runtime` 后请 **`Cmd + Q` 完全退出并重开 Codex**（如果重启时自动恢复旧标签页偶然超时，点一下页面上的「重试」即可）。
- **任何浏览器也能看**：随时运行 `node ~/.memory-cabinet/runtime/ui-server.mjs` 打开纯只读页面。
