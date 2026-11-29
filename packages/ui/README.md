# packages/ui — 纯只读可视化面板与本地服务

本目录提供被各端共用的只读前端界面（`render.mjs`）和本地 HTTP 服务（`server.mjs`），用来在浏览器、Antigravity 右侧栏和 Codex 左侧栏里直观查看《记忆柜》里的全部内容。

---

## 怎么保证面板只能看、改不坏（`server.mjs`）

1. **只允许本机打开**：强制只监听 `127.0.0.1`（随机或指定端口），局域网里的其他电脑完全连不上；
2. **后台拒绝一切写入请求**：只放行 `GET` 和 `HEAD`；如果收到 `POST` / `PUT` / `DELETE` / `PATCH`，一律拒收并返回 `405 Method Not Allowed`；
3. **畸形请求不崩溃 + 安全响应头**：遇到非法 URL 直接返回 `400 Bad Request`，响应自动带上 `X-Content-Type-Options: nosniff` 与 `Cache-Control: no-store`（禁止缓存旧页面）；
4. **三个只读接口**：
   - `GET /healthz` → 返回 `{"ok": true, "mode": "read-only"}`
   - `GET /` 或 `GET /index.html` → 返回打包好的完整只读 HTML 页面
   - `GET /api/overview?q=...` → 返回 JSON 快照（含筛选后的事件卡和 `archive/` 统计）

---

## 前端渲染与跨宿主兼容性（`render.mjs`）

- **零外部依赖单文件 HTML**：所有 CSS 样式与 JS 代码都内联在同一个 HTML 里，不请求任何外部 CDN，可以直接放进最严格的沙箱 `iframe` 里跑；
- **防脚本注入**：初始化数据里把 `<` 转义成 `\u003c`，所有展示文字全用 `textContent` / `createTextNode` 插入页面，不拼原生 HTML 字符串；
- **配色不跟宿主软件打架**：所有 CSS 颜色变量都加了 `--mc-*` 前缀，避免和 Antigravity / Codex 宿主页面自己定义的通用变量（如 `--muted`）撞名导致字色变暗看不清；
- **5 个页签**：包括「便签」「近况」「事件卡（支持空格多词筛选，嵌入式面板里还能触发远端查询）」「候选（把还没批的和已处理过的分开列）」「审计与记录（健康检查结果 + `archive/` 各类历史文件数量与体积统计 + 项目交接卡 + 读取和修改流水）」。

---

## Codex 桌面端嵌入握手原理

在 Codex Desktop 打开侧栏面板时（`renderCabinetHtml({ embedded: true })`），网页运行在一个双层 `iframe` 沙箱里，页面这样和宿主建立连接：
1. 使用 `<script type="module">` 等模块解析就绪后再发首包，避免双层沙箱还没接好时同步脚本提前发出消息石沉大海；
2. 通过 `window.parent.postMessage` 发出 MCP Apps `2026-01-26` 版本的 `ui/initialize` 握手请求；如果首包没收到回应，每 500ms 自动温和重试一次（最多 8 次，任一响应到达立即停下），防止首屏卡在 5 秒超时；
3. 握手成功后自动按宿主返回的 `hostContext.theme` 同步明暗模式，回发 `ui/notifications/initialized`，并静默调一次 `tools/call`（`memory_open_panel`）拉取最新记忆快照；
4. 正常应答宿主的 `ping` / `ui/resource-teardown` 请求，并监听 `ui/notifications/host-context-changed` 与 `ui/notifications/tool-result` 随时跟着宿主换肤或刷新数据。

---

## 启动方式

```bash
# 查看个人默认库（~/.memory-cabinet）
npm run ui

# 查看自带的虚构演示库
MEMORY_CABINET_HOME=./examples/synthetic npm run ui

# 指定端口与路径
node packages/ui/server.mjs --port 18765 --root ~/.memory-cabinet
```
