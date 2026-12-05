# OneConnect Live Smoke Test Checklist

Run these checks locally on your machine after building and linking the CLI:

```bash
npm install
npm run build
npm link
```

Verify `oneconnect --version` prints `0.1.0` in a fresh terminal. If any check fails, run:

```bash
oneconnect doctor --report
```

and copy-paste the report block.

---

## Setup for Smoke Testing

Create a fresh temporary git repository (also test a path with spaces, e.g. `mkdir "oneconnect smoke test"`):

```bash
mkdir oneconnect-smoke-test
cd oneconnect-smoke-test
git init
git config user.email "dev@example.com"
git config user.name "Dev"
echo "export const x = 1;" > index.ts
git add .
git commit -m "initial"
```

---

## 1. Two-Agent Scoping Test (Core Flow)

Run this in any shell to verify scoping before testing individual host UIs:

1. Log checkpoints as `antigravity` and `claude-code`:
   ```bash
   oneconnect init --yes
   oneconnect checkpoint --agent antigravity --type goal --text "Refactor auth"
   oneconnect checkpoint --agent antigravity --type intent --text "Editing index.ts" --files index.ts
   echo "export const x = 2;" > index.ts
   oneconnect checkpoint --agent claude-code --type note --text "PRIVATE_CLAUDE_NOTE"
   ```
2. List agents from `opencode`:
   ```bash
   oneconnect resume --list --agent opencode
   ```
   **Expected:** Shows `antigravity` with `! interrupted work` and `claude-code`.
3. Resume only `antigravity`:
   ```bash
   oneconnect resume --agent opencode --from antigravity
   ```
   **Expected:** Shows `"Refactor auth"` and `index.ts`; contains **nothing** from `claude-code` (`PRIVATE_CLAUDE_NOTE` must not appear).
4. Resume with `--none`:
   ```bash
   oneconnect resume --agent cursor --none
   ```
   **Expected:** Prints `"Started fresh"`, shows no agent memory and no git diff.

---

## 2. Antigravity (IDE & CLI)

1. Initialize in the test repo:
   ```bash
   oneconnect init --yes --tools antigravity --mcp
   ```
   **Expected:** Writes `.agents/rules/oneconnect.md`, `.agents/skills/resume-handoff/SKILL.md`, `.agents/hooks.json`, and `.agents/mcp_config.json`.
2. Open the folder in **Antigravity IDE** and also launch **Antigravity CLI** (`agy`) in the same folder.
3. **Trigger phrase & skill test:** Type `resume handoff` (and verify `.agents/skills/resume-handoff/SKILL.md` is discovered in both IDE and CLI).
   **Expected:** Agent runs `oneconnect resume --list --agent antigravity`, displays the list, and asks which scope to load without guessing.
4. **Hook & MCP test:** Ask the agent to edit `index.ts` (or inspect MCP tools `oc_list_agents`, `oc_checkpoint`, `oc_resume`).
   **Expected:** `oneconnect status` shows checkpoints recorded under `antigravity`.

---

## 3. OpenAI Codex CLI

1. Initialize:
   ```bash
   oneconnect init --yes --tools codex --mcp
   ```
   **Expected:** Writes `.agents/skills/resume-handoff/SKILL.md`, `.codex/hooks.json`, and `.codex/config.toml`.
2. **Trust check:** Launch `codex` in the project and **mark the project as trusted** when prompted (or in Codex settings).
   **Expected:** `oneconnect doctor` passes `codex:hooks` and `codex:skill` (with the reminder `[WARN] codex:trust`).
3. **Trigger phrase & hook test:** Type `resume handoff` in Codex, then ask Codex to make a small edit to `index.ts`.
   **Expected:** Codex lists agents using `--agent codex`; after the edit/turn, `oneconnect status` shows hook checkpoints under `codex`.
4. **MCP check:** Run `/mcp` in Codex and confirm `oneconnect` is connected with `oc_*` tools.

---

## 4. Claude Code

1. Initialize:
   ```bash
   oneconnect init --yes --tools claude-code --mcp
   ```
   **Expected:** Writes `.claude/skills/resume-handoff/SKILL.md`, `.claude/settings.json`, and `.mcp.json` (plus `CLAUDE.md` markers if `CLAUDE.md` exists).
2. **Trigger phrase test:** Launch `claude`, type `resume handoff` (or `/resume-handoff`).
   **Expected:** Claude runs `oneconnect resume --list --agent claude-code` and waits for your scope choice.
3. **Hook & MCP test:** Ask Claude to edit `index.ts`, then run `oneconnect status` and `/mcp`.
   **Expected:** `.claude/settings.json` `PostToolUse` + `Stop` hooks record checkpoints under `claude-code`, and `/mcp` shows `oneconnect`.

---

## 5. OpenCode

1. Initialize:
   ```bash
   oneconnect init --yes --tools opencode --mcp
   ```
   **Expected:** Writes `.opencode/commands/resume-handoff.md`, `.opencode/skills/resume-handoff/SKILL.md`, and `opencode.json`.
2. **Trigger phrase & checkpoint test:** Launch `opencode`, type `/resume-handoff` or `resume handoff`, choose a scope, and ask it to log a checkpoint (`oneconnect checkpoint --agent opencode --type note --text "OpenCode smoke test"`).
   **Expected:** `oneconnect status` shows `opencode` checkpoints; `opencode mcp list` shows `oneconnect`.

---

## 6. Kilo Code

1. Initialize:
   ```bash
   oneconnect init --yes --tools kilo --mcp
   ```
   **Expected:** Writes `.kilo/rules/oneconnect.md`, `.kilo/commands/resume-handoff.md`, `.kilo/skills/resume-handoff/SKILL.md`, and `.kilo/kilo.jsonc`.
2. **Trigger phrase & checkpoint test:** Open in Kilo Code, type `resume handoff` (or `/resume-handoff`), and ask it to log a checkpoint under `--agent kilo`.
   **Expected:** Kilo Code follows the rule/command using `--agent kilo` and `oneconnect status` shows the checkpoint.

---

## 7. Cursor

1. Initialize:
   ```bash
   oneconnect init --yes --tools cursor --mcp
   ```
   **Expected:** Writes `.cursor/rules/oneconnect.mdc`, `.cursor/commands/resume-handoff.md`, `.cursor/hooks.json`, and `.cursor/mcp.json`.
2. **Trigger phrase & hook test:** Open in Cursor Agent, type `resume handoff` (or `/resume-handoff`), then have Cursor edit `index.ts`.
   **Expected:** Cursor asks which scope to load (`--agent cursor`); `.cursor/hooks.json` `afterFileEdit` and `stop` hooks record checkpoints under `cursor`. Confirm `oneconnect` MCP server is active in Cursor MCP settings.

---

## 8. Freebuff (Unverified Hook Support — Smoke Test Carefully)

1. Initialize:
   ```bash
   oneconnect init --yes --tools freebuff --mcp
   ```
   **Expected:** Writes `AGENTS.md`, `.agents/skills/resume-handoff/SKILL.md`, and `.agents/mcp.json`.
2. **Trust gate check:** Launch `freebuff` in the folder and confirm `[y]` when prompted to trust `.agents/mcp.json`.
3. **Trigger phrase & checkpoint test:** Type `resume handoff` (or `/skill:resume-handoff`) and ask Freebuff to log a checkpoint with `--agent freebuff`.
   **Expected:** Verify whether Freebuff loads `AGENTS.md` and `.agents/skills/resume-handoff/SKILL.md`, and report back via `oneconnect doctor --report` if anything differs from `docs/research.md`.
