# 记忆柜（Memory Cabinet）— 内部架构与实现细节

> 这份文档写给想修改源码、排查跨端客户端兼容性、或了解底层机制的维护者。  
> 如果你只是想安装或日常使用记忆柜，直接看首页 [README.md](../README.md) 或 [5 分钟上手指南](../先看这个.md)。

---

## 1. 模块依赖顺序（`packages/core/src/ops/`）

写操作按严格单向依赖拆分，杜绝循环引用：

```text
helpers.mjs
   ▲
   ├── vault-init.mjs   （初始化空房间 / 切换三档写入权限）
   ├── candidates.mjs   （写候选、防重、批准转正、驳回）
   ├── records.mjs      （直写、删除同步清便签、替换旧卡、收起过期近况）
   ▼
migrate.mjs             （旧版数据搬家 + .bak 自动备份）
   ▲
ops.mjs                 （对外统一转发入口）
```

写操作约定：
- 任何改写文件的函数，必须先写总账本 `EVENTS.md`，确认写入后再更新 `HOT.md` / `NOW.md`，防止中途异常留下只有便签没有事件卡的悬空引用；
- 多张事件卡共用同一条合并便签时，`supersedeCard` 在未收到新摘要的前提下只替换 `refs:` 里的卡号，不覆盖共用正文；
- 每次写入通过 `<vault>/.cabinet.lock`（带进程 `pid` + 随机令牌，支持陈旧锁恢复）与同目录 `.tmp` 临时文件整体替换，保证多端并发写不损坏 Markdown。

---

## 2. 只读网页服务安全细节（`packages/ui/server.mjs`）

- 仅绑定回环地址 `127.0.0.1`（随机或指定端口），拒绝暴露给局域网；
- 只允许 `GET` / `HEAD`，其余 HTTP 写动词（`POST` / `PUT` / `DELETE` / `PATCH`）一律返回 `405 Method Not Allowed`；
- 畸形 URL 返回 `400 Bad Request` 不崩进程；所有响应固定带 `X-Content-Type-Options: nosniff` 与 `Cache-Control: no-store`；
- 前端渲染完全使用内联单文件 HTML（零外部 CDN），初始 JSON 中的 `<` 转义为 `\u003c`，动态文本统一走 `textContent` / `createTextNode` 防止脚本注入；
- CSS 变量全部带 `--mc-*` 前缀，防止在 Antigravity / Codex WebView 宿主环境下与通用主题变量（如 `--muted`）撞名导致字色变暗。

---

## 3. Codex 桌面端 MCP Apps 沙箱握手与防缓存

Codex Desktop 将 MCP UI 资源渲染在双层隔离沙箱 `iframe` 中，踩过并解决的关键兼容性细节如下：
1. **避免首屏 5 秒初始化超时**：普通同步 `<script>` 在双层沙箱桥尚未就绪时会抢先发出首包导致超时。前端改用 `<script type="module">`，并在收到响应前每 500ms 温和重试一次 `2026-01-26` `ui/initialize`（最多 8 次，任一响应到达立刻停止），随后回发 `ui/notifications/initialized` 并静默调一次 `tools/call`（`memory_open_panel`）拉最新快照；
2. **协议与入口声明**：`mcp-server` 主握手版本为 `2025-11-25`，资源 MIME 为 `text/html;profile=mcp-app`，`memory_open_panel` 声明 `annotations.readOnlyHint: true`、`_meta['openai/ui'].entrypoints: [{ type: 'global' }]` 与亮/暗双色 20×20 SVG 图标；
3. **内容哈希防缓存 URI**：资源地址自动拼上前端模板 SHA-256 前 12 位哈希 `ui://memory-cabinet/panel-<hash>.html`（同时保留 `ui://memory-cabinet/panel.html` 别名），避免前端代码升级后桌面端命中旧缓存。

---

## 4. 跨端对话增量同步与自动回搜（`sync.mjs` / `search.mjs`）

- **增量偏移追踪**：`logs/chat-sync-state.json` 记录每个源文件的 `byteOffset` 与 `mtimeMs`；无变更时直接跳过（0 抢锁、0 磁盘写）。文件增长时按行界读取完整新增片段，并在单个写入锁周期内按文件逐个更新状态与尾行防重签名，防止中途强杀导致重复追加；
- **Antigravity Hook 联动范围**：`Stop` 与 `SessionStart` 钩子仅在指向默认全局记忆库（`~/.memory-cabinet/`）时才顺带增量检查最近修改的 3 个 Codex 会话，避免切换 `MEMORY_CABINET_HOME` 测试库时污染测试数据；
- **流式搜索与滑窗摘要**：大 `.jsonl` 文件使用 256 KB 缓冲流式逐行扫描（无体积上限硬跳过）；仅对纯消息正文评分（不把客户端名称或 UTC 时间戳计入得分）；命中后围绕实际匹配位置前后截取 Unicode 码点安全的上下文窗口。
