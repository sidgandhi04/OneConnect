import { CLI_BIN } from "../../meta.js";
import { buildRulePointer } from "./agents-md.js";

export const KILO_RULE_ONECONNECT = buildRulePointer("kilo", {
  hasAutoHooks: true,
});

export const KILO_COMMAND_RESUME_HANDOFF = `---
description: Load scoped OneConnect task memory from another agent
---

# Resume OneConnect Handoff (Kilo Code)

1. If no scope was provided, run:
   \`${CLI_BIN} resume --list --agent kilo\`
   - If no agents have recorded memory yet, tell the user and continue normally.
   - Otherwise, show the list to the user, ask which agents/group/\`all\`/\`none\` to load, and **wait for their answer**.
2. If a scope was provided (\`from <a,b>\`, \`all\`, \`none\`, or \`<group>\`), map it directly:
   - \`from <a,b>\` -> \`--from <a,b>\`
   - \`all\` -> \`--all\`
   - \`none\` -> \`--none\`
   - \`<group>\` -> \`--group <name>\`
3. Run \`${CLI_BIN} resume --agent kilo <scope-flag>\` and continue from the briefing.
4. **Never** load another agent's memory unless the user explicitly chose it.
`;

export const KILO_SKILL_RESUME_HANDOFF = `---
name: resume-handoff
description: Load scoped OneConnect task memory from another coding agent in this project when the user says "resume handoff".
---

# Resume OneConnect Handoff (Kilo Code)

1. If the user did **not** specify a scope, run \`${CLI_BIN} resume --list --agent kilo\`. If no agents have recorded memory yet, tell the user and continue normally. Otherwise, show the list, ask which agents/group/\`all\`/\`none\` to load, and **wait for their answer**.
2. If the user **did** specify a scope, map \`from <a,b>\` -> \`--from <a,b>\`, \`all\` -> \`--all\`, \`none\` -> \`--none\`, \`<group>\` -> \`--group <name>\`.
3. Run \`${CLI_BIN} resume --agent kilo <scope-flag>\` and continue from the briefing.
4. **Never** load another agent's memory unless the user explicitly chose it.
`;
