# skill — 无 MCP 环境通用独立 Skill 包

如果目标 AI 工具暂不支持 **MCP** 协议，但支持标准的 **`SKILL.md`**（Agent Skill 规范）与命令行工具，可直接挂载 `skill/memory-cabinet/` 获得相同的记忆读写治理能力。

---

## 目录结构

```text
skill/
├── README.md                        # 本说明
└── memory-cabinet/
    ├── SKILL.md                     # 核心行为约定（先查后说、三档写入权限、级联遗忘）
    ├── scripts/
    │   ├── memory_brief.mjs         # 兼容旧调用的检索脚本（转发核心 searchVault）
    │   └── hot_check.mjs            # 兼容旧调用的健康巡检脚本（转发核心 auditVault）
    └── templates/                   # 空白骨架模板（HOT/NOW/EVENTS/CANDIDATES/S0_HANDOFF）
```

---

## 使用方式

1. **直接复制挂载**：将整个 `skill/memory-cabinet/` 文件夹放到目标 AI 客户端的 `skills/` 目录；
2. **配合已安装运行时**：若本机已运行过 `scripts/install.mjs --install-runtime`，AI 会优先通过 `node ~/.memory-cabinet/runtime/cli.mjs` 完成全部操作（读写同一份 `~/.memory-cabinet/`）；
3. **无全局运行时兜底**：也可直接在仓库目录下运行兼容脚本或 CLI：
   ```bash
   node skill/memory-cabinet/scripts/memory_brief.mjs "关键词" --brief
   node skill/memory-cabinet/scripts/hot_check.mjs --limit 3000 --stale-days 7
   ```
