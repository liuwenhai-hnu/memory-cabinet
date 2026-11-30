# Memory Cabinet（记忆柜）— AI 助手安装与使用说明

> 给 AI 助手（Antigravity / Codex / Claude Code / Cursor 等）读的落地指南。  
> 仓库地址：<https://github.com/liuwenhai-hnu/memory-cabinet>  
> 在线介绍页：<https://liuwenhai-hnu.github.io/memory-cabinet/>

## 1. 它是什么

- **本质**：放在用户自己电脑里的一套跨 AI 本地 Markdown 个人记忆库（默认路径 `~/.memory-cabinet/`）。
- **依赖**：仅需 **Node.js 18+**，零 `npm install`，零第三方依赖，零外部数据库。
- **能力**：提供 **13 个标准化 MCP 工具** + 统一命令行 `cli.mjs` + 本地纯只读可视化面板（网页版 / Antigravity 右侧栏 / Codex 桌面端面板）。
- **平台兼容**：一键自动接入 Antigravity 与 Codex 目前支持 **macOS / Linux**；Windows 可直接使用核心 CLI 与本地网页面板（`npm run ui`）。

---

## 2. 一键下载、测试与安装步骤

请在终端顺序执行（**不要使用任何危险覆盖参数**，安装器不会覆盖用户已有的 `~/.memory-cabinet/` 记忆文件）：

```bash
git clone https://github.com/liuwenhai-hnu/memory-cabinet.git
cd memory-cabinet

# 运行全部 5 组自动化测试（共 44 项检查，验证当前环境可用）
npm test

# 一键初始化本地记忆柜、部署独立运行目录，并自动配置已安装的 Antigravity / Codex
npm run setup
```

### 安装器会改动什么

- 若 `~/.memory-cabinet/` 不存在，初始化五层结构（`HOT.md`、`NOW.md`、`EVENTS.md`、`CANDIDATES.md`、`archive/`、`config.json`）并保留空模板注释；若已存在则保留用户全部现有记忆。
- 将无依赖独立运行程序部署到 `~/.memory-cabinet/runtime/`（原仓库移动后仍可继续工作）。
- 检测到 `~/.gemini/` 时：安装 Antigravity 插件到 `~/.gemini/config/plugins/memory-cabinet/`（**绝不修改** `~/.gemini/config/config.json`）。
- 检测到 `~/.codex/` 时：先将原 `~/.codex/config.toml` 备份为 `~/.codex/config.toml.bak.memory-cabinet`，再幂等写入或更新 `[mcp_servers.memory_cabinet]`（完整保留自定义子段如 `.env`），并安装 Codex Skill 到 `~/.codex/skills/memory-cabinet/`。

---

## 3. 各客户端生效方式

- **Antigravity IDE**：打开插件管理页确认启用 `memory-cabinet`（如曾旧版安装请重载一次插件）。新对话自动读取有效便签与近况，每轮回复结束后自动 0 额度增量保存完整问答原文到 `archive/conversations/`。
- **OpenAI Codex（桌面端 / CLI）**：
  1. 推荐将仓库 `adapters/codex/AGENTS.snippet.md` 中的 4 条协作规则追加到用户 `~/.codex/AGENTS.md` 末尾（先向用户确认），确保每次新对话都会主动调用 `memory_boot` 读取便签与近况；
  2. 完全退出并重开 Codex（macOS 按 `Cmd + Q`）使新 MCP 服务与面板生效；
  3. 需要把历史 Codex 会话同步进记忆柜时，可随时执行 `node ~/.memory-cabinet/runtime/cli.mjs sync-chats`。
- **Claude Desktop / Cursor / 其他支持本地 stdio MCP 的客户端**：
  在客户端的 MCP JSON 配置里添加如下配置（注意：`spawn` 不会自动展开 `~`，请把 `<你的用户绝对路径>` 替换为实际的 `$HOME` 绝对路径）：

```json
{
  "mcpServers": {
    "memory_cabinet": {
      "command": "node",
      "args": ["<你的用户绝对路径>/.memory-cabinet/runtime/mcp-server.mjs"]
    }
  }
}
```

- **不支持 MCP 的客户端**：挂载仓库内的 `skill/memory-cabinet/`，按提示调用 `node ~/.memory-cabinet/runtime/cli.mjs`。

---

## 4. 安装后自检

```bash
# 1. 健康检查（预期返回 ok: true，无报错）
node ~/.memory-cabinet/runtime/cli.mjs audit

# 2. 用虚构数据快速预览纯只读面板（可随时 Ctrl+C 关闭）
MEMORY_CABINET_HOME=./examples/synthetic npm run ui
# Windows PowerShell:
# $env:MEMORY_CABINET_HOME="./examples/synthetic"; npm run ui
```

---

## 5. 核心使用与安全红线（给 AI 助手的约定）

1. **三档权限默认第 1 档（`conservative`）**：未得到用户点头同意或用户明确说「记住这个」前，观察到的偏好与事实只通过 `memory_propose` 写入 `CANDIDATES.md` 草稿区，不擅自改写 `HOT.md` 或 `EVENTS.md`。
2. **改主意 vs 彻底忘掉**：
   - 用户改变想法：使用 `memory_supersede`（必须 `confirmedByUser: true`），保留旧事件卡标为已替代，同时更新关联便签；
   - 用户要求忘掉某事：使用 `memory_forget`（必须 `confirmedByUser: true`），只删除 `EVENTS.md` 事件卡以及 `HOT.md` / `NOW.md` 中的关联条目与引用，**不会删除 `archive/conversations/` 中的原始聊天记录**。
3. **可见范围隔离**：向外部机器人或子代理调用 `memory_boot` / `memory_brief` 时，只传 `scopes: ["all", "critical"]`，自动隐藏 `main` 私人条目；默认不检索 `archive/PRIVATE.md`。
4. **严禁外泄个人数据**：绝不能将 `~/.memory-cabinet/` 内的任何个人内容、系统用户名或真实绝对路径提交到公开仓库或外发。
