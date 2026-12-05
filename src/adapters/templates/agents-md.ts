import { CLI_BIN } from "../../meta.js";

export function buildInstructionSnippet(bakedAgentId?: string): string {
  const idPlaceholder = bakedAgentId ?? "<your-id>";
  const identifyLine = bakedAgentId
    ? `- **Your agent id:** Always pass \`--agent ${bakedAgentId}\` on every \`${CLI_BIN}\` call (use a local/global \`${CLI_BIN}\` install; if not on PATH, run your pinned local/npx binary).`
    : `- **Identify yourself:** Pass \`--agent <your-id>\` on every \`${CLI_BIN}\` call (\`antigravity\`, \`opencode\`, \`claude-code\`, \`codex\`, \`cursor\`, \`kilo\`, \`freebuff\`, \`gemini-cli\`, \`windsurf\`, \`cline\`, \`copilot\`). If unsure, run \`${CLI_BIN} whoami\`. Use a global or local \`${CLI_BIN}\` install so checkpoint calls stay fast.`;

  return `## OneConnect (Shared Task Memory)

OneConnect stores per-project, agent-scoped task checkpoints in \`.oneconnect/\` so another coding agent can resume your work if you hit a usage limit.

${identifyLine}
- **On \`resume handoff\`:**
  1. If the user did **not** specify a scope, run \`${CLI_BIN} resume --list --agent ${idPlaceholder}\`. If no agents have recorded memory yet, tell the user and continue normally.
  2. Otherwise, show the list to the user, ask which agents/group/\`all\`/\`none\` to load, and **wait for their answer**.
  3. If the user **did** specify a scope, map it directly: \`from <a,b>\` -> \`--from <a,b>\`, \`all\` -> \`--all\`, \`none\` -> \`--none\`, \`<group>\` -> \`--group <name>\`.
  4. Run \`${CLI_BIN} resume --agent ${idPlaceholder} <scope-flag>\` and continue from the briefing.
  5. **Never** load another agent's memory unless the user explicitly chose it.
- **Intent-before-edit:** Before editing files, log an intent:
  \`${CLI_BIN} checkpoint --agent ${idPlaceholder} --type intent --text "<what you are about to change>" --files <path1,path2>\`
  After the edit succeeds, close it with the returned id:
  \`${CLI_BIN} checkpoint --agent ${idPlaceholder} --type done --ref <id> --text "<outcome>"\`
- **Checkpoint frequently & close sessions cleanly:** Log \`goal\`, \`decision\`, \`note\`, and \`next\` as you work. At the end of a session, if possible, close any open intents and write one \`handoff\` checkpoint.`;
}

export const AGENTS_MD_SNIPPET = buildInstructionSnippet();
