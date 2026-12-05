import { CLI_BIN } from "../../meta.js";

export const CLAUDE_SKILL_RESUME_HANDOFF = `---
name: resume-handoff
description: Load scoped OneConnect task memory from another coding agent in this project. Use when the user says "resume handoff" or invokes /resume-handoff.
---

# Resume OneConnect Handoff (Claude Code)

Follow these steps strictly:

1. If the user did **not** specify a scope (\`from <a,b>\`, \`all\`, \`none\`, or a group name), run:
   \`${CLI_BIN} resume --list --agent claude-code\`
   - If no agents have recorded memory yet, tell the user and continue normally.
   - Otherwise, show the list to the user, ask which agents/group/\`all\`/\`none\` to load, and **wait for their answer**.
2. If the user **did** specify a scope, map it directly:
   - \`from <a,b>\` -> \`--from <a,b>\`
   - \`all\` -> \`--all\`
   - \`none\` -> \`--none\`
   - \`<group>\` -> \`--group <name>\`
3. Run \`${CLI_BIN} resume --agent claude-code <scope-flag>\` and continue from the briefing.
4. **Never** load another agent's memory unless the user explicitly chose it.
`;
