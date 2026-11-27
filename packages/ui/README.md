# packages/ui — 严格只读可视化面板与本地服务

本目录提供被三个端共用的只读前端界面（`render.mjs`）和本地静态 HTTP 服务（`server.mjs`），用于可视化浏览《记忆柜》全部状态。

---

## 物理级只读安全契约（`server.mjs`）

1. **仅限本机回环**：默认强制监听 `127.0.0.1`（随机或指定端口），绝不监听局域网公网地址；
2. **拒绝一切写入动作**：仅放行 `GET` 与 `HEAD`；收到 `POST` / `PUT` / `DELETE` / `PATCH` 一律返回 `405 Method Not Allowed`；
3. **畸形请求保护与防嗅探头**：非法 URL 返回 `400 Bad Request` 不崩进程，响应自带 `X-Content-Type-Options: nosniff` 与 `Cache-Control: no-store`；
4. **接口一览**：
   - `GET /healthz` → `{"ok": true, "mode": "read-only"}`
   - `GET /` 或 `GET /index.html` → 渲染完整单文件只读 HTML
   - `GET /api/overview?q=...` → 返回 JSON 概览（含过滤后的事件卡与 `archive/` 统计）

---

## 前端渲染与跨宿主兼容性（`render.mjs`）

- **零外部依赖单文件 HTML**：所有 CSS 与 JS 内联打包在同一份 HTML 内（无 CDN 请求），直接适配受限沙箱 iframe；
- **XSS 安全**：初始数据转义 `<` 为 `\u003c`，所有动态文本全通过 `textContent` / `createTextNode` 渲染；
- **主题变量完全隔离**：全套 CSS 自定义属性均加 `--mc-*` 前缀，避免与 Antigravity / Codex 宿主页面注入的通用变量（如 `--muted`）冲突；
- **五大页签与归档展示**：包含「便签」「近况」「事件卡（支持空格多词搜索及嵌入式远端查询）」「候选（待裁决与已裁决分离）」「审计与记录（健康巡检 + `archive/` 分类文件数与体积统计 + 项目交接卡 + 注入与变更流水）」。

---

## Codex MCP Apps 嵌入协议握手

当 `renderCabinetHtml({ embedded: true })` 在 Codex Desktop 沙箱中加载时：
1. 使用 `<script type="module">` 避免在双层沙箱尚未连接完毕前同步脚本抢跑；
2. 通过 `window.parent.postMessage` 发起 MCP Apps `2026-01-26` 版本的 `ui/initialize` 请求，并在首包未被响应时每 500ms 自动温和重试（最多 8 次，任一响应到达立刻停止）；
3. 收到响应后自动同步宿主 `hostContext.theme`（暗/亮模式），回发 `ui/notifications/initialized`，并静默调一次 `tools/call` (`memory_open_panel`) 拉取最新快照；
4. 支持应答宿主的 `ping` / `ui/resource-teardown` 请求，并监听 `ui/notifications/host-context-changed` 与 `ui/notifications/tool-result` 实时刷新。

---

## 启动方式

```bash
# 查看个人默认库（~/.memory-cabinet）
npm run ui

# 查看演示示例库
MEMORY_CABINET_HOME=./examples/synthetic npm run ui

# 指定端口与路径
node packages/ui/server.mjs --port 18765 --root ~/.memory-cabinet
```
