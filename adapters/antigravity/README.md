# adapters/antigravity — Antigravity IDE 插件包

本目录为 **Antigravity** 提供全套原生记忆体验。运行 `npm run setup`（或单独安装 `--target antigravity`）后，完整插件会部署到 `~/.gemini/config/plugins/memory-cabinet/`。

---

## 插件包结构（`plugin/`）

```text
adapters/antigravity/plugin/
├── plugin.json                     # 插件基本信息与推荐开局问法
├── mcp_config.json                 # 注册 memory-cabinet stdio MCP 服务（13 个工具）
├── hooks.json                      # 绑定新会话启动与每轮回复结束时的自动触发器
├── hooks/
│   ├── session-start.sh / .mjs     # 新对话自动读取有效便签与近况
│   └── stop-sync.sh / .mjs         # 每轮回复结束后 0 额度保存完整问答原文到 archive/conversations/
├── sidecars/panel/                 # 右侧边栏只读面板（启动本地 127.0.0.1 只读服务）
├── rules/AGENTS.md                 # 主动提炼观察与按档授权写作规范
└── skills/memory-cabinet/SKILL.md  # Antigravity 专用工具用法与说明索引
```

---

## 工作方式

1. **新对话自动想起重点（`SessionStart`）**：自动带出符合可见范围的便签和未过期近况（空记忆库时 0 输出、不建日志文件）。
2. **聊完自动存完整问答原文（`Stop`）**：每次回复结束后在本地按新增字节增量保存完整用户提问和 AI 正式回答（剔除工具刷屏和思考过程），0 模型额度消耗。*(当记忆库指向默认全局目录 `~/.memory-cabinet/` 时，两个钩子还会顺手增量同步本机 `~/.codex/sessions/` 中最新修改的最多 3 个会话，让双端互相打通；使用独立测试路径时不会触碰全局 Codex。)*
3. **13 个 MCP 工具 + 右侧只读面板**：随时检索或按档位写入，右侧面板纯只读防误改。

---

## 安装与生效

```bash
node scripts/install.mjs --init-vault --install-runtime --target antigravity
```

安装脚本**不会修改** `~/.gemini/config/config.json`；安装后去插件管理页确认启用 `memory-cabinet`（更新代码后重载插件或重启 Antigravity）即可。
