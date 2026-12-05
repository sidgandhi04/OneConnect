# OneConnect — Architecture & Design Decisions

Decisions recorded during planning and implementation when choosing simpler, reversible options.

---

## ADR-001: Zero Runtime Dependencies in Phase 1 Core & CLI
- **Date:** 2026-12-05
- **Decision:** Implement Phase 1 core library, CLI argument parser, schema validation, and ID generation using only Node.js built-in modules (`node:fs`, `node:path`, `node:child_process`, `node:crypto`, `node:os`). Only devDependencies (`typescript`, `vitest`, `@types/node`) are used for building and testing. (`@modelcontextprotocol/sdk` and `zod` will be added only when implementing the optional MCP server in Phase 4, or kept optional.)
- **Rationale:** Satisfies Rule 4 ("Keep the core tiny. Prefer zero or very few dependencies. The tool must install and run through npx without native compilation"), keeps startup instantaneous for frequent `oneconnect checkpoint` calls from agents, and eliminates supply-chain/native-build failures on Windows/macOS/Linux.

## ADR-002: Monotonic Sortable IDs Without External ULID Package
- **Date:** 2026-12-05
- **Decision:** Generate 26-character Crockford Base32 ULID-compatible IDs (`01...`) using `Date.now()` (48-bit timestamp) + `crypto.randomBytes(10)` (80-bit randomness) in `src/core/id.ts`.
- **Rationale:** Matches the spec example (`"id": "01J..."`), guarantees lexicographical chronological ordering, and avoids an external package dependency.

## ADR-003: Per-Agent Append-Only JSONL + Windows-Safe Path Normalization
- **Date:** 2026-12-05
- **Decision:** Each agent writes exclusively to `.oneconnect/agents/<agent-id>/log.jsonl`. File paths passed via `--files` are normalized relative to the project root using forward slashes (`/`), and compared case-insensitively on Windows during git salvage matching.
- **Rationale:** Eliminates cross-agent file lock contention while ensuring declared files match `git status --porcelain` output consistently across Windows and Unix.

## ADR-004: Safe Non-Interactive Defaults + Explicit Agent Identity
- **Date:** 2026-12-05
- **Decision:** `checkpoint` and `resume` resolve agent identity in strict order: (1) `--agent <id>` flag, (2) `ONECONNECT_AGENT` env var, (3) known tool environment variables (`CLAUDECODE`, `CODEX_SANDBOX`/`CODEX_THREAD_ID`, `OPENCODE_CLIENT`, `CURSOR_AGENT`/`CURSOR_TRACE_ID`, `KILO_DATA_DIR`/`KILO_TELEMETRY_LEVEL`). If unresolved, commands fail fast with a clear message telling the user/agent to pass `--agent <id>` or run `oneconnect whoami`.
- **Rationale:** Prevents silent misattribution under an empty or wrong agent id (Section 9.3).

## ADR-005: Byte-Exact `uninstall` for Marker-Wrapped Files
- **Date:** 2026-12-05
- **Decision:** When `init` inserts the `<!-- oneconnect:start --> ... <!-- oneconnect:end -->` block into an existing `AGENTS.md`, it appends cleanly after existing content (with a deterministic separator), and `uninstall` strips the marker block and any separator it added. If `AGENTS.md` did not exist before `init` (tracked in `.oneconnect/manifest.json` or detected when empty after removal), `uninstall` removes the file completely.
- **Rationale:** Guarantees `init` followed by `uninstall` restores the original `AGENTS.md` byte-for-byte (Section 15 acceptance criteria) without leaving trailing whitespace or empty files.

## ADR-006: Token Budget Estimation & Truncation Order
- **Date:** 2026-12-05
- **Decision:** Estimate tokens as `Math.ceil(text.length / 4)` with a default budget of `2000` tokens (target 1,500–2,500 tokens). When over budget, keep Interrupted Work, Goal, and Git Salvage first, then truncate older `note`/`done`/`decision` entries newest-first.
- **Rationale:** Deterministic, zero-dependency, and guarantees the highest-signal recovery context survives truncation.

## ADR-007: ESM TypeScript Package Targeting Node >= 20
- **Date:** 2026-12-05
- **Decision:** Use ESM (`"type": "module"`) with TypeScript `NodeNext` module resolution, compiling to `dist/` with a `#!/usr/bin/env node` bin entry at `dist/cli/index.js`.
- **Rationale:** Standard modern Node.js CLI packaging compatible with `npx`, Vitest, and `@modelcontextprotocol/sdk` (ESM-first) in Phase 4.

## ADR-008: Single-Constant Package & Binary Naming (`src/meta.ts`)
- **Date:** 2026-12-05
- **Decision:** Define `PACKAGE_NAME`, `CLI_BIN`, and `PACKAGE_VERSION` in `src/meta.ts` and import them across templates, adapters, MCP registrations, hooks, and CLI help/doctor output.
- **Rationale:** Makes switching to a scoped npm fallback (`@oneconnect/cli`) or bumping version a clean, centralized change instead of hunting string literals across files.

