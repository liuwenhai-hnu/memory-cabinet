# memory-cabinet-inject (v1.0)

给 DSH 用的只读注入插件（无第三方依赖、单文件 `index.js`）：

- **真正的可见范围过滤**：支持 `config.scopes`（主对话默认 `["all", "main", "critical"]`，QQ/微信或子代理可设 `["all", "critical"]`），只注入对应便签；
- **近况板（`NOW.md`）支持**：只注入尚未超过 `review_by` 复核日的近况；
- **空模板静默**：刚建好、只含占位注释的模板文件不会注入噪音，也不会建日志；
- **双布局兼容**：同时兼容 `<工作区>/memory/HOT.md` 与全局 `~/.memory-cabinet/HOT.md`（配置 `useGlobalVault: true` 或 `allowAnyCwd: true` 即可跨项目共享个人记忆）；
- **码点安全截断 + 日志轮转**：按码点截断不切碎 emoji，日志超过 256 KB 自动轮转。

```bash
node test/selftest.mjs
```
