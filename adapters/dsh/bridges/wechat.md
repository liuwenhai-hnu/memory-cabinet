# 微信通道接线（文档，不含代码）

微信端一般接在 DSH 的通道插件上：DSH 启动后插件自动连，不需要每次扫码。

## 典型链路

```
微信（本人账号发给机器人）
   └─ DSH 微信通道插件（包名 `deepseek-harness-weixin`，patch 行 id 常为 `weixin-channel`）
        └─ 绑定一个 profile / agent preset
             └─ 你的 Agent（和电脑端共享记忆柜，但用受限可见范围）
```

## 共享记忆柜时的可见范围配置

```yaml
- id: memory-cabinet-inject
  name: memory-cabinet-inject
  config:
    scopes: ["all", "critical"]
```

## 踩过的坑

1. **凭据单独存**：微信登录凭据写在 profile 的 `.credentials.yaml` 的 refs 里，不进仓库、不进日志。
2. **preset 别用错**：通道的 `agentPreset` 如果设成带子代理的通用 preset，可能报 `requires a scoped preset Context`；换一个更简单的预设或单独给通道配一个。
3. **验证方式**：连上后发 `/bot-ping` 应回 `pong`；trace 里出现 `connection-ready` 才算真连上。
4. **凭据包别乱删**：DSH 升级后插件依赖闭包可能缺失，缺包会被静默跳过，表现是「插件装了但没反应」。

## 边界

- 微信端按需向主记忆申请片段，不默认拿 `main` 全量。
- 不重放历史 Outbox，不启动旧的自动发送。
- 人设可以不同，事实以记忆柜的事件卡为准。
