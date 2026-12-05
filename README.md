# OneConnect

> **Early Release (`v0.1.0`):** Core CLI, scoping, git salvage, hooks, and MCP stdio server are implemented and tested; live host-tool smoke testing is in progress (see [docs/SMOKE_TEST.md](docs/SMOKE_TEST.md)).

**Per-project, agent-scoped task memory and instant handoff when an AI coding agent hits its usage limit.**

<!-- PLACEHOLDER: Record docs/demo.gif using `vhs docs/demo.tape` and replace this line with: ![OneConnect demo](docs/demo.gif) -->
*Demo GIF placeholder (`docs/demo.gif` — generate with `vhs docs/demo.tape`):*

```text
$ oneconnect resume --list --agent opencode
Agents with memory in this project:
  1. antigravity            last active 12 min ago   "Refactoring auth middleware"   ! interrupted work
  2. claude-code            last active 2 h ago      "Writing payment webhook tests"
  3. codex                  last active 2 h ago      "Adding retry logic to webhooks"
  4. opencode (this agent)  last active 3 days ago
Groups: team-a = antigravity, opencode
Options: choose numbers, agent names, a group name, "all", or "none".
```

## Quickstart

> **Note:** `npx oneconnect` requires `oneconnect@0.1.0` to be published to npm first. Before the first npm publish (or when testing from source), run `npm install && npm run build && npm link` in this repo so `oneconnect` is available locally on your `PATH`.

```bash
cd my-project
npx oneconnect init
# In any agent, type: resume handoff
```

Prefer letting an agent set it up for you? Paste this into any coding agent:

> `Run npx oneconnect init in this project and tell me exactly what it changed.`

To also register the optional MCP stdio server for detected tools:

```bash
npx oneconnect init --mcp
```

---

## Why OneConnect?

Developers switch between AI coding tools (**Claude Code**, **OpenAI Codex CLI**, **OpenCode**, **Kilo Code**, **Cursor**, **Antigravity**, **Freebuff**, and others) when one hits a usage or rate limit mid-task. Because each tool stores chat history in its own private format, switching tools normally forces you to re-explain the goal, decisions, edited files, and what broke.

OneConnect stores lightweight, append-only checkpoints inside `.oneconnect/` per project—scoped strictly by agent id—so the next agent picks up cleanly without leaking unrelated agents' context.

---

## Tool Support

Last verified against official documentation: **2026-12-05** (see [docs/research.md](docs/research.md) for sources, unverified markers, and verification ledger).

Status reflects the **core flow** (trigger phrase `resume handoff`, checkpoints, and reliable agent identity resolution):

| Tool | Instructions / Rules | Slash Command / Skill | Auto-Checkpoint via Hooks | MCP (`init --mcp`) | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **AGENTS.md (Universal)** | `AGENTS.md` | — | — | — | **full** |
| **Claude Code** | `CLAUDE.md` / `.claude/CLAUDE.md` / `CLAUDE.local.md` (if present; else `AGENTS.md`) | `.claude/skills/resume-handoff/SKILL.md` | `.claude/settings.json` (`PostToolUse`, `Stop`, `SessionEnd`) | `.mcp.json` | **full** |
| **OpenCode** | `AGENTS.md` | `.opencode/commands/resume-handoff.md`, `.opencode/skills/resume-handoff/SKILL.md` | Optional (via plugin) | `opencode.json` / `.opencode/opencode.json` | **full** |
| **OpenAI Codex CLI** | `AGENTS.override.md` (if non-empty; else `AGENTS.md`) | `.agents/skills/resume-handoff/SKILL.md` | `.codex/hooks.json` (`PostToolUse`, `Stop`, `SessionEnd`; requires project trust) | `.codex/config.toml` | **full** |
| **Kilo Code** | `.kilo/rules/oneconnect.md` + `AGENTS.md` (`.kilocode/` if detected) | `.kilo/commands/resume-handoff.md`, `.kilo/skills/resume-handoff/SKILL.md` | None | `.kilo/kilo.jsonc` / `kilo.jsonc` | **full** |
| **Cursor** | `.cursor/rules/oneconnect.mdc` + `AGENTS.md` | `.cursor/commands/resume-handoff.md` | `.cursor/hooks.json` (`afterFileEdit`, `stop`) | `.cursor/mcp.json` | **full** |
| **Antigravity** | `.agents/rules/oneconnect.md` + `AGENTS.md` (+ `GEMINI.md` if present) | `.agents/skills/resume-handoff/SKILL.md` | `.agents/hooks.json` (`PostToolUse`, `Stop`) | `.agents/mcp_config.json` | **full** |
| **Freebuff** | `AGENTS.md` | `.agents/skills/resume-handoff/SKILL.md` (`/skill:resume-handoff`) | Unverified (not documented on `freebuff.com`) | `.agents/mcp.json` | **partial** |
| **Gemini CLI / Windsurf / Cline / Copilot** | Generic `AGENTS.md` | — | — | — | **manual** |

---

## How Scoping Works

```text
                      Project folder (e.g. ~/code/my-app)
 ┌────────────────────────────────────────────────────────────────────┐
 │                                                                    │
 │   Agents (each one writes only under its own agent id)             │
 │                                                                    │
 │   Antigravity    OpenCode     Claude Code      Codex               │
 │        │             │             │             │                 │
 │        └──────┬──────┘             └──────┬──────┘                 │
 │               │   trigger phrase / CLI / MCP tools                 │
 │               ▼                           ▼                        │
 │        ┌──────────────────────────────────────────┐                │
 │        │            OneConnect core               │                │
 │        │  checkpoint · resume · scope · salvage   │                │
 │        └───────┬───────────────────────┬──────────┘                │
 │                │ append-only           │ read-only                 │
 │                ▼                       ▼                           │
 │   .oneconnect/                    git (status, diff, log)          │
 │     config.json                                                    │
 │     agents/antigravity/log.jsonl                                   │
 │     agents/opencode/log.jsonl                                      │
 │     agents/claude-code/log.jsonl                                   │
 │     agents/codex/log.jsonl                                         │
 │     groups.json     local.json (gitignored)                        │
 └────────────────────────────────────────────────────────────────────┘
```

- **Nothing loads silently:** Typing `resume handoff` runs `oneconnect resume --list`, shows agents with memory, and asks which scope to load (`--from <a,b>`, `--group <name>`, `--all`, or `--none`).
- **Direct shortcuts:** `resume handoff from antigravity`, `resume handoff team-a`, `resume handoff all`, or `resume handoff none`.
- **Shared git working tree filtering:** When resuming `--from` specific agents or a `--group`, uncommitted git changes are filtered to files declared in those agents' `intent`/`done` checkpoints; other changed files are reported only as a count (`N other changed file(s) not attributed to the selected agents`). Passing `--none` loads zero agent memory and zero diff.
- **Parallel isolation tip:** For true filesystem isolation between parallel agent groups, use **git worktrees** (one worktree per group). Each worktree gets its own `.oneconnect/`, or can target a shared one with `--project <path>`.

---

## CLI Reference

| Command | Purpose |
| :--- | :--- |
| `oneconnect init [--yes] [--tools a,b\|all] [--mcp] [--no-gitignore]` | Detect tools, create `.oneconnect/`, write marker-wrapped snippets/skills/hooks |
| `oneconnect checkpoint --agent <id> --type <type> --text "..." [--files a,b] [--ref <id>]` | Append a `goal`, `intent`, `done`, `decision`, `note`, `next`, or `handoff` checkpoint |
| `oneconnect resume --list [--agent <me>]` | List agents with memory, interrupted-work flags, groups, and last-choice suggestions |
| `oneconnect resume --agent <me> (--from a,b \| --group <name> \| --all \| --none) [--max-tokens <n>]` | Print a token-budgeted handoff briefing |
| `oneconnect status` | Show agents, groups, last checkpoints, interrupted intents, and git state |
| `oneconnect salvage [--from a,b \| --group <name>]` | Show unfinished `intent` checkpoints and matching uncommitted changes |
| `oneconnect group <set\|list\|remove> ...` | Manage named agent groups in `.oneconnect/groups.json` |
| `oneconnect watch --agent <id> [--interval 300] [--once]` | Opt-in lightweight snapshotter for uncommitted file lists |
| `oneconnect whoami` | Print the agent id OneConnect resolves in the current environment |
| `oneconnect doctor [--report]` | Verify adapters, markers, hooks, MCP configs, groups, and print a copyable diagnostic report |
| `oneconnect uninstall [--yes] [--delete-data \| --keep-data]` | Remove marker-wrapped blocks and OneConnect-created files cleanly |
| `oneconnect mcp [--agent <id>] [--project <path>]` | Start the stdio MCP server (`oc_list_agents`, `oc_checkpoint`, `oc_resume`, `oc_salvage`, `oc_set_group`) |

All commands support `--json` and `--project <path>`.

---

## Limits & Honesty

- **Early release (`v0.1.0`):** All 7 tool adapters are verified against automated fixture, idempotency, byte-exact uninstall, hook, and MCP tests; live host-tool behavior can still drift across tool releases. Run [docs/SMOKE_TEST.md](docs/SMOKE_TEST.md) and `oneconnect doctor --report` if anything misbehaves.
- **Cannot prevent half-edited files:** If an agent hits a usage limit mid-edit, OneConnect cannot stop it from leaving partial changes on disk. Instead, unmatched `intent` checkpoints + declared-file git diffs surface the exact interrupted files immediately.
- **Cannot see limits coming:** No major coding agent warns the model inside its prompt before a usage cap hits. Frequent small checkpoints plus lifecycle hooks (for Claude Code, Codex, Cursor, and Antigravity) keep loss minimal.
- **Rule-following is voluntary:** Agents can skip `AGENTS.md` instructions. Where supported, hooks record `PostToolUse` / `afterFileEdit` and `Stop` checkpoints automatically.
- **Secret redaction:** Common API keys, bearer tokens, private keys, database credential URLs, and `.env` secrets are redacted before writing to `log.jsonl`, and `.oneconnect/` is gitignored by default. Still, review logs carefully before choosing `--no-gitignore` in a shared repository.

---

## Recording the Demo GIF

See [docs/demo.tape](docs/demo.tape) and [examples/demo-project](examples/demo-project) for an offline, under-60-second VHS script that records `docs/demo.gif`.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) to add or fix a tool adapter in ~20 lines.

## License

[MIT](LICENSE)
