import { CLI_BIN } from "../../meta.js";

export function buildInstructionSnippet(bakedAgentId?: string): string {
  const id = bakedAgentId ?? "<id>";
  const idRule = bakedAgentId
    ? `Pass \`--agent ${bakedAgentId}\` on every \`${CLI_BIN}\` call.`
    : `Pass \`--agent <id>\` on every \`${CLI_BIN}\` call (\`antigravity\`, \`opencode\`, \`claude-code\`, \`codex\`, \`cursor\`, \`kilo\`, \`freebuff\`, \`gemini-cli\`, \`windsurf\`, \`cline\`, \`copilot\`; run \`${CLI_BIN} whoami\` if unsure).`;

  return `## OneConnect (Shared Task Memory)
Stores per-project, agent-scoped checkpoints in \`.oneconnect/\`. ${idRule}
- **On \`resume handoff\`:**
  - No scope given: run \`${CLI_BIN} resume --list --agent ${id}\`. If empty, say so and continue. Else show the list, ask which agents/group/\`all\`/\`none\` to load, and **wait**.
  - Scope given: map \`from <a,b>\`→\`--from <a,b>\`, \`all\`→\`--all\`, \`none\`→\`--none\`, \`<group>\`→\`--group <name>\`. Run \`${CLI_BIN} resume --agent ${id} <flag>\`.
  - **Never** load another agent's memory unless the user explicitly chose it.
- **Checkpoints (keep low overhead):**
  - Before a task/batch of edits, log one \`intent\`: \`${CLI_BIN} checkpoint --agent ${id} --type intent --text "<summary>" --files a,b\`
  - Hooks/plugins auto-log per-file edits on supported tools — do **not** run a separate \`checkpoint\` turn per file edit. Batch calls in parallel when possible.
  - At session end, close open intents (\`--type done --ref <id>\`) and write one brief \`handoff\` (plus \`decision\`/\`note\` only when non-obvious).`;
}

/**
 * Lightweight per-tool rule pointer when AGENTS.md holds the full protocol,
 * avoiding ~350 tokens/turn of duplicated standing instructions.
 */
export function buildRulePointer(
  agentId: string,
  options: { hasAutoHooks?: boolean } = {},
): string {
  const hookLine = options.hasAutoHooks
    ? `File edits and stops are auto-logged by hooks/plugins — skip per-file \`checkpoint\` calls; log one task-level \`intent\` before editing and close with \`done --ref <id>\` + one brief \`handoff\`.`
    : `Log one task-level \`intent\` before editing and close with \`done --ref <id>\` + one brief \`handoff\`.`;

  return `## OneConnect
Your agent id is \`${agentId}\`. Always pass \`--agent ${agentId}\` on every \`${CLI_BIN}\` call.
Follow \`AGENTS.md\` for \`resume handoff\` (never load another agent's memory unless chosen).
${hookLine}
`;
}

export const AGENTS_MD_SNIPPET = buildInstructionSnippet();
