# adapters/codex — OpenAI Codex 桌面端 / CLI 接入指南

本目录负责把《记忆柜》接入 **OpenAI Codex**（CLI 与桌面端 App），让 Codex 与 Antigravity、DSH 实时读写本机同一套 `~/.memory-cabinet/`。

---

## 包含文件

- `skills/memory-cabinet/SKILL.md`：Codex 专用 Skill，定义工具调用优先级与写入红线；
- `config.mcp.example.toml`：标准的 `[mcp_servers.memory_cabinet]` 配置片段示例；
- `AGENTS.snippet.md`：建议追加到 `~/.codex/AGENTS.md` 末尾的 4 条全局协作用语。

---

## 安装步骤

### 1. 一键安装 Skill 与 MCP 配置

在仓库根目录运行：

```bash
node scripts/install.mjs --init-vault --install-runtime --target codex
```

安装器会自动完成三件事：
1. 若缺失则自动部署无依赖运行时到 `~/.memory-cabinet/runtime/`；
2. 复制 Skill 到 `~/.codex/skills/memory-cabinet/`；
3. 先把原有的 `~/.codex/config.toml` 备份为 `~/.codex/config.toml.bak.memory-cabinet`，再幂等写入或更新 `[mcp_servers.memory_cabinet]`（绝不覆盖你原有的 `[memories]` 或其他服务配置）。

### 2. 让 Codex 每轮稳定遵守记忆柜规则（强烈推荐）

Codex 的 Skill 属于按需触发。为了确保它在**任意工作区的新对话**里都能自觉遵守“先查后说、未同意先写候选、删卡真忘”原则，建议将 [AGENTS.snippet.md](./AGENTS.snippet.md) 中的内容追加到你的 `~/.codex/AGENTS.md` 末尾（建议先留 `.bak` 备份）。

> 说明：如果你本机同时开启了 Codex 内置的 `[memories]`，它只存 Codex 自己的会话摘要，与跨端《记忆柜》并行不冲突。

---

## Codex 桌面端左侧栏原生入口（MCP Apps）

本项目的 MCP 服务已完整对接 Codex Desktop 的 **MCP Apps** 协议：
- **协议握手**：服务端支持 `2025-11-25` MCP 版本；`memory_open_panel` 声明了 `openai/ui: { entrypoints: [{ type: 'global' }] }`、只读注解与亮/暗双色 SVG 图标，资源格式为 `text/html;profile=mcp-app`；
- **沙箱防超时与防缓存**：前端采用 `<script type="module">`、带 500ms 自动重试的 `ui/initialize` → `ui/notifications/initialized` 握手、自适应宿主主题以及内容哈希 URI（`ui://memory-cabinet/panel-<hash>.html`，同时保留 `ui://memory-cabinet/panel.html` 别名）。

---

## 验证与常见排障

```bash
# 确认 MCP 已启用
codex mcp list
```

- **更新代码后桌面端没变化 / 面板首屏卡超时**：Codex 后台常驻的 `mcp-server.mjs` 子进程会在内存中保留旧代码，且冷启动 MCP 线程约需数秒。同步新版 `runtime` 后请 **`Cmd + Q` 完全退出并重开 Codex**（若自动恢复旧标签页时超时，点击页面「重试」即可）。
- **任何浏览器同样可读**：`node ~/.memory-cabinet/runtime/ui-server.mjs`。
