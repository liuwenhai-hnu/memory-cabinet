# memory-cabinet-panel (v1.0) —— 侧栏只读「记忆柜」页

纯只读，一个字节都不写。相对 v0.1 修复了以下问题：

1. 事件卡按码点安全截断（不会切碎 emoji）；
2. 卡号支持两位及以上序号（`\d{2,}`），并按**最新在前**排序后再截取；
3. 候选区正确过滤「已驳回 / 拒绝 / 作废 / 已晋升 / drop」等已裁决状态；
4. 新增「近况（`NOW.md`）」页签与过期标记；
5. 新增配置项校验与 `ctx.logger.warn` 回落；同时兼容 `<root>/memory/` 与全局 `~/.memory-cabinet/`。

```bash
node test/selftest.mjs
```
