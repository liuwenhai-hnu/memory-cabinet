# packages/ui — 纯只读可视化面板与本地服务

本目录提供各端共用的只读前端界面（`render.mjs`）和本地 HTTP 服务（`server.mjs`），用来在浏览器、Antigravity 右侧栏和 Codex 左侧栏里查看《记忆柜》里的全部内容。

---

## 怎么保证面板只能看、改不坏

1. **只允许本机打开**：强制绑定 `127.0.0.1`，局域网其他设备无法访问；
2. **后台拒绝一切写入请求**：仅放行 `GET` 与 `HEAD`，其余写动词一律返回 `405 Method Not Allowed`；
3. **畸形请求不崩溃**：非法 URL 返回 `400 Bad Request`；
4. **只读接口**：
   - `GET /healthz` → `{"ok": true, "mode": "read-only"}`
   - `GET /` 或 `GET /index.html` → 完整单文件只读 HTML（零外部 CDN，自动跟随宿主深浅配色）
   - `GET /api/overview?q=...` → 返回 JSON 快照（含 5 个页签数据与 `archive/` 分类统计）

> 防 XSS、CSS 变量隔离以及 Codex 双层沙箱 iframe 握手原理见 [docs/architecture.md](../../docs/architecture.md)。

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
