import { CLI_BIN } from "../../meta.js";

export const SHARED_DOT_AGENTS_SKILL = `---
name: resume-handoff
description: Load scoped OneConnect task memory from another coding agent in this project when the user says "resume handoff".
---

# Resume OneConnect Handoff

Use the agent id configured for your tool (\`codex\` in Codex, \`antigravity\` in Antigravity, \`freebuff\` in Freebuff, or run \`${CLI_BIN} whoami\` if unsure).

1. If the user did **not** specify a scope, run:
   \`${CLI_BIN} resume --list --agent <your-id>\`
   - If no agents have recorded memory yet, tell the user and continue normally.
   - Otherwise, show the list to the user, ask which agents/group/\`all\`/\`none\` to load, and **wait for their answer**.
2. If the user **did** specify a scope, map it directly:
   - \`from <a,b>\` -> \`--from <a,b>\`
   - \`all\` -> \`--all\`
   - \`none\` -> \`--none\`
   - \`<group>\` -> \`--group <name>\`
3. Run \`${CLI_BIN} resume --agent <your-id> <scope-flag>\` and continue from the briefing.
4. **Never** load another agent's memory unless the user explicitly chose it.
`;
