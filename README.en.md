# Memory Cabinet

[简体中文](./README.md) | **English** | [Interactive Website](https://liuwenhai-hnu.github.io/memory-cabinet/) | [MIT License](./LICENSE) | Requires **Node.js 18+** (zero `npm install`, zero external dependencies; **macOS / Linux** for one-command Antigravity/Codex setup — core CLI & web UI work on Windows too)

**A local-first, plain-Markdown personal memory folder shared across your AI tools.**  
Stop re-explaining your habits, decisions, and past context every time you switch between **OpenAI Codex**, **Antigravity**, **Claude Desktop**, or **Cursor**. Your memories stay as ordinary UTF-8 Markdown files on your disk, loaded on demand, editable by you anytime, and viewable in a strictly read-only panel.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/panel-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/panel-light.png">
  <img alt="Memory Cabinet Read-Only Panel" src="./docs/assets/panel-light.png" width="860">
</picture>

---

## What It Feels Like to Use

- **Monday (in Codex)**: You tell the AI, *"When explaining complex concepts, draw simple diagrams first and keep answers concise."* It saves that preference cleanly.
- **Tuesday (new session in Antigravity)**: You ask about an unfamiliar topic — the AI already knows your preferred learning style without you repeating anything.
- **Two weeks later**: You change your mind on a project plan, or tell it to forget something. Old decisions remain archived as traceable history (`supersede`), while deleted memories are cleanly removed from both detailed cards and quick hot notes (`forget`) so they stay out of new chats — **your raw conversation archives in `archive/conversations/` stay untouched**.

---

## Why Not Just Use Cloud Vector Memory?

| Dimension | Typical Cloud / Black-Box Memory | Memory Cabinet |
| :--- | :--- | :--- |
| **Where it lives** | Stored in a vendor's cloud or opaque vector DB | Plain Markdown & JSONL files on your own drive (`~/.memory-cabinet/`) |
| **How it writes** | Silently auto-extracts noisy guesses | Tiered permissions: defaults to **Draft first, write only after your OK** |
| **Deleting & changing** | Deleted facts reappear from old summaries; edits overwrite history | Deleting clears cards and linked hot notes together without deleting raw chat archives; updates keep the old version for reference |
| **Switching AI clients** | Locked into one app or vendor | Shared via standard **MCP**, Skills, and CLI across Codex, Antigravity, Claude Desktop, Cursor, etc. |
| **Privacy** | Everything mixed into one pool | Separate personal-only notes from shared scopes; sensitive files (`archive/PRIVATE.md`) skipped by default |
| **UI Safety** | Read and write buttons mixed together | Dedicated **strictly read-only** web panel (`127.0.0.1`, `GET`/`HEAD` only) + Antigravity sidebar & Codex Desktop app panel |

---

## Quick Start (3 Steps)

### 1. Try the demo risk-free (synthetic sample data)

```bash
git clone https://github.com/liuwenhai-hnu/memory-cabinet.git
cd memory-cabinet

# Run all 5 automated test suites (no npm install required)
npm test

# Launch the read-only local panel with synthetic sample memories
MEMORY_CABINET_HOME=./examples/synthetic npm run ui
```

### 2. One-command local setup

```bash
npm run setup
```

This creates `~/.memory-cabinet/` (without overwriting existing files), installs a self-contained zero-dependency runtime, and auto-configures detected Antigravity and Codex setups on **macOS / Linux** (backing up existing `config.toml` to `.bak.memory-cabinet` first).

Restart **Codex** (quit completely; `Cmd + Q` on macOS) or reload the **Antigravity** plugin to activate all 13 MCP tools and the read-only panels (Antigravity sidebar & Codex Desktop app/tool panel).

---

## Five-Layer Memory Model

1. **Hot Notes (`HOT.md`)**: Short core preferences and boundaries loaded automatically at the start of a chat in Antigravity, or via `memory_boot` rules in Codex and other clients (`~300–800 tokens`, filtered by visibility scope).
2. **Short-Term Focus (`NOW.md`)**: Time-boxed notes (exams, sprints, travel) tagged with `review_by: YYYY-MM-DD`. Expired items automatically stop entering prompts and remind you to archive them.
3. **Event Cards (`EVENTS.md`)**: The detailed ledger of confirmed decisions and milestones, searched on demand by keyword.
4. **Candidate Inbox (`CANDIDATES.md`)**: A staging table where AI logs observations awaiting your approval (with automatic duplicate & stale-item reminders).
5. **Cold Archive (`archive/`)**: Long-term documents and complete, un-truncated Q&A history (`archive/conversations/`). Antigravity auto-syncs each turn with **0 token cost** (and picks up recent Codex sessions when using the default vault); standalone Codex users can run `sync-chats` anytime. Costs **0 tokens** while idle; auto-searched only when core layers (`HOT`, `NOW`, `EVENTS`, `CANDIDATES`) have no full keyword match.

---

## Permission Tiers

Switch anytime via `~/.memory-cabinet/config.json` or `node packages/core/cli.mjs set-autonomy <tier>`:

| Tier | Config | Propose Candidates | Write Events / Focus (`EVENTS` / `NOW`) | Edit Hot Notes (`HOT.md`) | Delete / Supersede |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 1 (Default)** | `conservative` | Allowed | Needs your confirmation | Needs your confirmation | Always requires explicit confirmation |
| **Tier 2** | `semi-auto` | Allowed | Automatic | Needs your confirmation | Always requires explicit confirmation |
| **Tier 3** | `auto` | Allowed | Automatic | Automatic | Always requires explicit confirmation |

---

## Project Layout & Docs

- Full Chinese documentation: [README.md](./README.md)
- 5-minute beginner guide (Chinese): [先看这个.md](./先看这个.md)
- Core engine & CLI: [packages/core/README.md](./packages/core/README.md)
- MCP server (13 tools & Codex Apps UI): [packages/mcp-server/README.md](./packages/mcp-server/README.md)
- Read-only UI panel: [packages/ui/README.md](./packages/ui/README.md)
- Antigravity / Codex / Standalone Skill / DSH adapters: [adapters/](./adapters/) & [skill/README.md](./skill/README.md)
- Maintainer architecture & protocol notes: [docs/architecture.md](./docs/architecture.md)

MIT License — see [LICENSE](./LICENSE).
