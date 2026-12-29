# OneConnect — Phase 0 Research

**Date checked:** 2026-12-05  
**Scope:** Target AI coding agents, ecosystem conventions, MCP TypeScript SDK, npm availability, and cross-platform/git implementation details.

> **Status Definition (Core Flow Only):**  
> A tool's **Status** (`full` | `partial` | `manual`) is defined strictly by the core OneConnect flow: (1) trigger phrase (`resume handoff`) loads reliably, (2) checkpoints work, and (3) agent identity resolves reliably. Optional extras (MCP registration, session-log import) do **not** lower the core status. Tools are only marked **Verified `full`** after their Phase 2 adapter and fixture tests pass.

---

## Summary Tool Support Table

| Tool | Project Instructions | Slash Commands / Skills | MCP Support | Identity Resolution (Primary + Env Hint) | Auto-Checkpoint via Hooks | Local Session Logs (Optional) | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **AGENTS.md (Universal)** | `AGENTS.md` | N/A (plain Markdown) | N/A | Self-identify via snippet + `whoami` | None | N/A | **full** (verified) |
| **Claude Code** | `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` (if any exist, `AGENTS.md` is ignored); `AGENTS.md` fallback (v2.1.277+); `@AGENTS.md` import for older versions | `.claude/skills/<name>/SKILL.md`, `.claude/commands/*.md` (legacy) | `.mcp.json` (project), `~/.claude/settings.json` | Baked-in `--agent claude-code` in `CLAUDE.md` / skill; env hint: `CLAUDECODE=1`, `CLAUDE_CODE_ENTRYPOINT` (**verified**) | **Yes** — `.claude/settings.json` (`PostToolUse` on `Edit\|Write`, `Stop`, `SessionEnd`) | `~/.claude/projects/<encoded-cwd>/<uuid>.jsonl` | **full** (verified) |
| **OpenCode** | `AGENTS.md` (`CLAUDE.md` fallback) | `.opencode/commands/*.md`, `.opencode/skills/<name>/SKILL.md` | `opencode.json` / `.opencode/opencode.json` (`mcp` key) | Self-identify via `AGENTS.md` + baked-in `--agent opencode` in command/skill; env hint: `OPENCODE_CLIENT` (**unverified** as shell-injected signal) | **Yes** — `.opencode/plugins/oneconnect.js` (`tool.execute.after`, `session.idle`; auto-loaded on startup) | `~/.local/share/opencode/` (JSON / SQLite) | **full** (verified) |
| **OpenAI Codex CLI** | First non-empty of `AGENTS.override.md`, then `AGENTS.md` per folder | `.agents/skills/<name>/SKILL.md` | `.codex/config.toml` / `~/.codex/config.toml` (`[mcp_servers.*]`, project requires trust) | Baked-in `--agent codex` in `AGENTS.override.md` / skill; env hints: `CODEX_SANDBOX`, `CODEX_THREAD_ID`, `CODEX_CI` (**unverified** in official docs) | **Yes** — `.codex/hooks.json` (`PostToolUse`, `Stop`, `SessionEnd`; requires project trust) | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | **full** (verified) |
| **Kilo Code** | `AGENTS.md`, `.kilo/rules/` (registered in `kilo.jsonc` `instructions`; `.kilocode/rules/` legacy, write only if detected) | `.kilo/commands/`, `.kilo/skills/`, `.kilo/agents/` (`.kilocode/workflows/` legacy) | `kilo.jsonc` or `.kilo/kilo.jsonc` (latter wins if both exist) | Self-identify via `AGENTS.md` + baked-in `--agent kilo` in `.kilo/` rule/command; no env hint | **Yes** — `.kilo/plugins/oneconnect.js` (`tool.execute.after`, `session.idle`; auto-loaded on startup) | Internal extension/CLI state | **full** (verified) |
| **Cursor** | `AGENTS.md` and `.cursor/rules/*.mdc` | `.cursor/commands/*.md` (**verified**) | `.cursor/mcp.json` (**verified**) | Baked-in `--agent cursor` in `.cursor/rules/*.mdc` + `.cursor/commands/`; env hints: `CURSOR_AGENT`, `CURSOR_TRACE_ID` (**unverified** in official docs across all terminals) | **Yes** — `.cursor/hooks.json` (`afterFileEdit`, `stop`) | SQLite `state.vscdb` in User `globalStorage` / `workspaceStorage` | **full** (verified) |
| **Antigravity** | `AGENTS.md`, `GEMINI.md`, `.agents/rules/*.md` | `.agents/skills/<name>/SKILL.md` (sources disagree on flat `.md` vs folder; test IDE & CLI) | `.agents/mcp_config.json` (project) and `~/.gemini/config/mcp_config.json` (global; path varies by surface) | Baked-in `--agent antigravity` in `.agents/rules/*.md`; no env hint | **Yes** — `.agents/hooks.json` (`PostToolUse`, `Stop`) | Product-specific (`transcript.jsonl`) | **full** (verified; test skills on IDE/CLI) |
| **Freebuff** | `AGENTS.md` (takes precedence over `CLAUDE.md`) | `.agents/skills/<name>/SKILL.md` (`/skill:resume-handoff`) or `.claude/skills/` | `.agents/mcp.json` (`mcpServers`; prompts to trust local dir) | Self-identify via `AGENTS.md` + `.agents/skills/resume-handoff/SKILL.md` (`--agent freebuff`); no env hint | **Partial/Unverified** — Desktop exposes *Settings > Hooks* (disabled until approved); project hook file format unverified | Internal CLI session state (`--continue`) | **partial** (unverified project hook file; awaiting live smoke test) |
| **Gemini CLI** *(out of Phase 2 scope)* | `GEMINI.md`, `AGENTS.md` | `.gemini/skills/` | `.gemini/settings.json` | Self-identify via `AGENTS.md` | None wired | `~/.gemini/` | **manual** (via `AGENTS.md`) |
| **Windsurf** *(out of Phase 2 scope)* | `.windsurf/rules/*.md`, `.windsurfrules`, `AGENTS.md` | Workflows/rules | Global MCP config | Self-identify via `AGENTS.md` | None wired | Internal IDE storage | **manual** (via `AGENTS.md`) |
| **Cline** *(out of Phase 2 scope)* | `.clinerules` / `.clinerules/`, `AGENTS.md` | Rules/workflows | Global `cline_mcp_settings.json` | Self-identify via `AGENTS.md` | None wired | VS Code globalStorage JSON | **manual** (via `AGENTS.md`) |
| **GitHub Copilot Agent Mode** *(out of Phase 2 scope)* | `.github/copilot-instructions.md`, `AGENTS.md` | `.github/skills/` | `.vscode/mcp.json` | Self-identify via `AGENTS.md` | None wired | VS Code chat storage | **manual** (via `AGENTS.md`) |

---

## Verification Ledger (Sources & Dates)

| Item Checked | Status | Source & Date |
| :--- | :--- | :--- |
| Claude Code memory precedence (`CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md`, conditional `AGENTS.md`, `@AGENTS.md`) | **Verified** | https://code.claude.com/docs/en/memory (checked 2026-12-05) |
| Claude Code hook events (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`, `StopFailure`, `SessionEnd`) & `.claude/settings.json` shape | **Verified** | https://code.claude.com/docs/en/hooks (checked 2026-12-05) |
| Claude Code env vars (`CLAUDECODE=1`, `CLAUDE_CODE_ENTRYPOINT`) | **Verified** | https://code.claude.com/docs/en/hooks & Claude Code CLI runtime docs (checked 2026-12-05) |
| Codex `AGENTS.override.md` precedence & `.codex/hooks.json` (`SessionStart`, `SessionEnd`, `PreToolUse`, `PostToolUse`, `UserPromptSubmit`) & project trust requirement | **Verified** | https://developers.openai.com/codex & Codex docs (checked 2026-12-05) |
| Codex env vars (`CODEX_SANDBOX`, `CODEX_THREAD_ID`, `CODEX_CI`) | **Unverified** (observed in community tooling/repos, not confirmed in official OpenAI docs; hint-only) | https://developers.openai.com/codex (checked 2026-12-05) |
| OpenCode `AGENTS.md`, `.opencode/commands/*.md`, `.opencode/skills/<name>/SKILL.md`, `opencode.json` | **Verified** | https://opencode.ai/docs (checked 2026-12-05) |
| OpenCode `OPENCODE_CLIENT` | **Unverified as shell-injected identity** (documented as an input config env var defaulting to `cli`; hint-only) | https://opencode.ai/docs (checked 2026-12-05) |
| Kilo Code `.kilo/` (`rules`, `commands`, `skills`, `agents`), `kilo.jsonc` / `.kilo/kilo.jsonc`, legacy `.kilocode/` | **Verified** | https://kilo.ai/docs (checked 2026-12-05) |
| Kilo Code plugins (`tool.execute.after`, `session.idle`) & `kilo.jsonc` `instructions` | **Verified** — `.kilo/plugins/*.js` auto-loads on startup; `instructions` registers `.kilo/rules/oneconnect.md` | https://kilo.ai/docs (re-checked 2026-12-29) |
| Kilo Code env identity (`KILO_DATA_DIR`, `KILO_TELEMETRY_LEVEL`) | **Verified negative** — env vars are not identity signals | User & https://kilo.ai/docs (checked 2026-12-05) |
| Cursor `.cursor/commands/*.md` & `.cursor/mcp.json` | **Verified** | https://cursor.com/docs (checked 2026-12-05) |
| Cursor `.cursor/hooks.json` (`sessionStart`, `beforeShellExecution`, `beforeMCPExecution`, `beforeFileEdit`, `afterFileEdit`, `stop`) | **Verified** | https://cursor.com/docs/hooks (checked 2026-12-05) |
| Cursor env vars (`CURSOR_AGENT`, `CURSOR_TRACE_ID`) | **Unverified** in official Cursor docs across all terminal modes (hint-only) | https://cursor.com/docs (checked 2026-12-05) |
| Antigravity `.agents/` (`rules/*.md`, `skills/<name>/SKILL.md`, `hooks.json`, `mcp_config.json`), `AGENTS.md`, `GEMINI.md` | **Verified** (global MCP path varies by surface: `~/.gemini/config/`, `~/.gemini/antigravity-cli/`, `~/.gemini/antigravity/`; skills format differs across sources — test both IDE & CLI) | https://antigravity.google/docs/customization-discovery/ (checked 2026-12-05) |
| Freebuff `AGENTS.md` (precedence over `CLAUDE.md`), `.agents/skills/<name>/SKILL.md` (`/skill:<name>`), `.agents/mcp.json` (`mcpServers` + `[y/N]` trust gate) | **Verified in `freebuff.com` docs** (config paths not yet live-tested locally) | https://freebuff.com (checked 2026-12-05) |
| Freebuff hook support (Desktop *Settings > Hooks* vs project hook file) | **Unverified project file format** — Desktop documents approving hooks in *Settings > Hooks*, no confirmed project-level JSON file path | https://freebuff.com (re-checked 2026-12-29) |

---

## Section A: Target Tool Notes

### 1. Claude Code
- **Sources:** https://code.claude.com/docs/en/memory, https://code.claude.com/docs/en/hooks (checked 2026-12-05)
- **Project instruction file:** Reads `CLAUDE.md`, `.claude/CLAUDE.md`, and `CLAUDE.local.md`. `AGENTS.md` is read **only** when none of those files exist in the working directory or any ancestor directory (v2.1.277+). If any `CLAUDE.md` / `CLAUDE.local.md` exists, `AGENTS.md` is ignored.
- **Adapter strategy:** Detect `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md`, and `.claude/`. If a `CLAUDE.md` file exists (or `CLAUDE.local.md` exists without a root `CLAUDE.md`), insert the marker block into `CLAUDE.md` (with `--agent claude-code` baked in and optional `@AGENTS.md` import note for older versions). If none of those exist, `AGENTS.md` handles instructions and `.claude/` files are only written if `.claude/` is present or Claude Code is selected.
- **Slash commands / skills:** `.claude/skills/resume-handoff/SKILL.md` (invocable as `/resume-handoff`), plus legacy `.claude/commands/*.md`.
- **Hooks:** `.claude/settings.json` (`hooks` object with `PostToolUse` matcher `"Edit|Write"`, `Stop`, and `SessionEnd` calling `oneconnect hook claude-code --event <Event>`).
- **MCP:** `.mcp.json` (`{ "mcpServers": { ... } }`) for Phase 4.
- **Identity:** Baked-in `--agent claude-code` in `CLAUDE.md` / skill; env hint `CLAUDECODE=1` / `CLAUDE_CODE_ENTRYPOINT` (**verified**).

### 2. OpenAI Codex CLI
- **Sources:** https://developers.openai.com/codex (checked 2026-12-05)
- **Project instruction file:** In each folder, Codex reads the first non-empty of `AGENTS.override.md`, then `AGENTS.md`. If `AGENTS.override.md` exists and is non-empty, `AGENTS.md` in that folder is ignored.
- **Hooks:** `.codex/hooks.json` (`SessionStart`, `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `SessionEnd`). Project `config.toml` and `.codex/hooks.json` only load when the project is trusted in Codex (`doctor` must warn about trust).
- **Skills:** `.agents/skills/<name>/SKILL.md`.
- **MCP:** `.codex/config.toml` / `~/.codex/config.toml` (`[mcp_servers.<name>]`, requires project trust).
- **Identity:** Baked-in `--agent codex`; env hints (`CODEX_SANDBOX`, `CODEX_THREAD_ID`, `CODEX_CI`) are **unverified** in official docs (hint-only).

### 3. OpenCode
- **Sources:** https://opencode.ai/docs (checked 2026-12-05)
- **Project instruction file:** `AGENTS.md` (walks up from cwd to root; falls back to `CLAUDE.md`).
- **Slash commands / skills:** `.opencode/commands/<name>.md` and `.opencode/skills/<name>/SKILL.md`.
- **MCP:** `opencode.json` / `.opencode/opencode.json` (`mcp` key).
- **Hooks:** `.opencode/plugins/oneconnect.js` (auto-loaded local ESM plugin hooking `tool.execute.after` and `session.idle`; requires restart if OpenCode was already open).
- **Identity:** Baked-in `--agent opencode` in command/skill + self-identify via `AGENTS.md`; `OPENCODE_CLIENT` is **unverified** as a shell-injected identity signal (hint-only).

### 4. Kilo Code
- **Sources:** https://kilo.ai/docs (checked 2026-12-05)
- **Project instruction file:** `AGENTS.md` and `.kilo/rules/` (current layout). Treat `.kilocode/rules/` and `.kilocode/workflows/` as legacy and write them only if detected.
- **Slash commands / skills:** `.kilo/commands/`, `.kilo/skills/`, `.kilo/agents/`.
- **MCP:** `kilo.jsonc` or `.kilo/kilo.jsonc` (`.kilo/kilo.jsonc` wins if both exist).
- **Hooks:** `.kilo/plugins/oneconnect.js` (auto-loaded local ESM plugin hooking `tool.execute.after` and `session.idle`; requires reload/restart if Kilo Code was already open). `kilo.jsonc` / `.kilo/kilo.jsonc` also registers `.kilo/rules/oneconnect.md` in `instructions`.
- **Identity:** Baked-in `--agent kilo` in `.kilo/` rule/command + `AGENTS.md`; no env hint.

### 5. Cursor
- **Sources:** https://cursor.com/docs, https://cursor.com/docs/hooks (checked 2026-12-05)
- **Project instruction file:** `AGENTS.md` and `.cursor/rules/*.mdc` (YAML frontmatter `description`, `globs`, `alwaysApply`).
- **Slash commands:** `.cursor/commands/<name>.md` (**verified**).
- **MCP:** `.cursor/mcp.json` (**verified**).
- **Hooks:** `.cursor/hooks.json` (`sessionStart`, `beforeShellExecution`, `beforeMCPExecution`, `beforeFileEdit`, `afterFileEdit`, `stop`) (**verified**).
- **Identity:** Baked-in `--agent cursor` in `.cursor/rules/` and `.cursor/commands/`; `CURSOR_AGENT` / `CURSOR_TRACE_ID` **unverified** in official docs across all terminals (hint-only).

### 6. Antigravity
- **Sources:** https://antigravity.google/docs/customization-discovery/ (checked 2026-12-05)
- **Project instruction file:** `AGENTS.md`, `GEMINI.md`, `.agents/rules/*.md`.
- **Skills:** `.agents/skills/<name>/SKILL.md` (note: sources disagree on flat `.md` vs `SKILL.md` folders; verify on both IDE and CLI in Phase 2).
- **Hooks:** `.agents/hooks.json` (`SessionStart`, `PreToolUse`, `PostToolUse`, `PreInvocation`, `PostInvocation`, `Stop`).
- **MCP:** Project `.agents/mcp_config.json`, or global `~/.gemini/config/mcp_config.json` (caveat: global path varies by surface: `~/.gemini/config/`, `~/.gemini/antigravity-cli/`, `~/.gemini/antigravity/` — detect, do not assume).
- **Identity:** Baked-in `--agent antigravity` in `.agents/rules/oneconnect.md`; no env hint.

---

## Section B: Ecosystem Research

### 1. Current State of `AGENTS.md`
- `AGENTS.md` (https://agents.md/, stewarded under the Agentic AI Foundation) is the cross-tool standard for project instructions, honoured by Codex, OpenCode, Kilo Code, Cursor, Antigravity, Gemini CLI, GitHub Copilot, and Claude Code (conditionally when no `CLAUDE.md` / `CLAUDE.local.md` exists).

### 2. Existing Handoff / Memory Projects & Differentiation
- **MCP Memory Servers** (e.g., MemoryLake, Datamcp, memory-bank servers): Require MCP server setup and typically store un-scoped or global memory.
- **Git-native handoff patterns** (`HANDOFF.md` / `CONTINUE.md`, `claude-codex-handoff`): Depend on manual summary generation or target two specific tools.
- **OneConnect differentiation:** CLI-first + zero-daemon, strict per-agent append-only scoping (`.oneconnect/agents/<id>/log.jsonl`) with chat-based scope selection, and abrupt-cutoff recovery via `intent`/`done` + declared-file git salvage + lifecycle hooks.

### 3. Latest MCP TypeScript SDK (`@modelcontextprotocol/sdk`)
- **Source:** https://modelcontextprotocol.io/ (checked 2026-12-05)
- Uses `McpServer` (`@modelcontextprotocol/sdk/server/mcp.js`) + `StdioServerTransport` (`@modelcontextprotocol/sdk/server/stdio.js`). Log diagnostics to `stderr` only (`stdout` is reserved for JSON-RPC).

### 4. npm Package Name Availability
- Web search on `npmjs.com` for `oneconnect` and `@oneconnect/cli` returned no published packages at those exact names (closest unrelated results: `@withone/cli`, `@withone/connect`). Confirm via `npm view oneconnect` online before Phase 5 publish.

---

## Section C: Technical Research

### 1. Reading Git State Without Dependencies
- `git rev-parse --show-toplevel`, `git rev-parse --is-inside-work-tree`, `git status --porcelain=v1 -z -uall`, `git diff --numstat -z`, `git diff --cached --numstat -z`, `git log -n 5 --oneline`.
- Handle non-git directories and unborn `HEAD` (zero-commit repos) without throwing. Filter `.oneconnect/` paths out of workspace salvage diffs so OneConnect's own state never appears as unattributed code changes.

### 2. Cross-Platform Concerns (Windows, macOS, Linux)
- Normalize paths to relative POSIX (`/`) and compare case-insensitively on `win32`.
- Preserve line endings outside marker blocks and store original trailing whitespace in `.oneconnect/manifest.json` for byte-exact `uninstall`.
- Isolate writes per agent (`agents/<id>/log.jsonl`) with brief retry on transient Windows `EBUSY`/`EPERM`.

### 3. Briefing Token Budget
- Default `2000` tokens (`~4 chars/token`), preserving Interrupted Work, latest Goal, and Scoped Git Changes first, then truncating older items newest-first.
