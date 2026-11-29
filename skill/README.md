# skill — 无 MCP 环境的通用独立 Skill 包

如果你的 AI 客户端暂时不支持 **MCP** 协议，但支持标准的 **`SKILL.md`** 和命令行调用，可以直接挂载 `skill/memory-cabinet/`，让它照样按同一套规矩读写你电脑上的 `~/.memory-cabinet/`。

---

## 目录结构

```text
skill/
├── README.md                        # 本说明
└── memory-cabinet/
    ├── SKILL.md                     # 核心行为约定（先查后说、三档写入权限、删卡同步清便签）
    ├── scripts/
    │   ├── memory_brief.mjs         # 兼容旧调用的检索脚本（转发核心 searchVault）
    │   └── hot_check.mjs            # 兼容旧调用的健康检查脚本（转发核心 auditVault）
    └── templates/                   # 空白骨架模板（HOT/NOW/EVENTS/CANDIDATES/S0_HANDOFF）
```

---

## 使用方式

1. **直接复制挂载**：把整个 `skill/memory-cabinet/` 文件夹放进目标 AI 客户端的 `skills/` 目录；
2. **配合已装好的运行时**：如果你之前跑过 `scripts/install.mjs --install-runtime`，AI 会优先调用 `node ~/.memory-cabinet/runtime/cli.mjs` 完成所有读写（和 Antigravity / Codex 共用同一份 `~/.memory-cabinet/`）；
3. **还没装全局运行时也能用**：直接在仓库目录下运行兼容脚本或命令行即可：
   ```bash
   node skill/memory-cabinet/scripts/memory_brief.mjs "关键词" --brief
   node skill/memory-cabinet/scripts/hot_check.mjs --limit 3000 --stale-days 7
   ```
