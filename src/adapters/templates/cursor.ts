import { CLI_BIN } from "../../meta.js";
import { buildRulePointer } from "./agents-md.js";

export const CURSOR_RULE_ONECONNECT = `---
description: "OneConnect shared task memory and agent-scoped handoff protocol"
alwaysApply: true
---

${buildRulePointer("cursor", { hasAutoHooks: true })}`;

export const CURSOR_COMMAND_RESUME_HANDOFF = `# Resume OneConnect Handoff (Cursor)

1. If no scope was specified (\`from <a,b>\`, \`all\`, \`none\`, or a group name), run:
   \`${CLI_BIN} resume --list --agent cursor\`
   - If no agents have recorded memory yet, tell the user and continue normally.
   - Otherwise, show the list to the user, ask which agents/group/\`all\`/\`none\` to load, and **wait for their answer**.
2. If a scope was specified, map it directly:
   - \`from <a,b>\` -> \`--from <a,b>\`
   - \`all\` -> \`--all\`
   - \`none\` -> \`--none\`
   - \`<group>\` -> \`--group <name>\`
3. Run \`${CLI_BIN} resume --agent cursor <scope-flag>\` and continue from the briefing.
4. **Never** load another agent's memory unless the user explicitly chose it.
`;
