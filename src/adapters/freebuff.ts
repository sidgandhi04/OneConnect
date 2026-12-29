import fs from "node:fs";
import path from "node:path";
import { hasIntactMarkers } from "./markers.js";
import { makeMcpServersFileWrite } from "./mcp-helpers.js";
import { SHARED_DOT_AGENTS_SKILL } from "./templates/dot-agents-skill.js";
import type {
  Adapter,
  AdapterContext,
  DoctorCheck,
  FileWrite,
  SetupNotice,
} from "./types.js";

function hasFreebuffCustomAgents(projectDir: string): boolean {
  const dotAgentsDir = path.join(projectDir, ".agents");
  if (!fs.existsSync(dotAgentsDir)) return false;
  try {
    const entries = fs.readdirSync(dotAgentsDir, { withFileTypes: true });
    return entries.some(
      (e) =>
        e.isFile() && (e.name.endsWith(".ts") || e.name.endsWith(".tsx")),
    );
  } catch {
    return false;
  }
}

export const freebuffAdapter: Adapter = {
  id: "freebuff",
  displayName: "Freebuff",
  detect(projectDir: string): boolean {
    return (
      fs.existsSync(path.join(projectDir, ".agents", "mcp.json")) ||
      fs.existsSync(path.join(projectDir, ".freebuff")) ||
      hasFreebuffCustomAgents(projectDir)
    );
  },
  files(_ctx: AdapterContext): FileWrite[] {
    return [
      {
        path: ".agents/skills/resume-handoff/SKILL.md",
        content: SHARED_DOT_AGENTS_SKILL,
        mode: "replace",
      },
    ];
  },
  mcp(_ctx: AdapterContext): FileWrite[] {
    return [makeMcpServersFileWrite(".agents/mcp.json", "freebuff")];
  },
  doctor(projectDir: string): DoctorCheck[] {
    const checks: DoctorCheck[] = [];

    const agentsMdPath = path.join(projectDir, "AGENTS.md");
    const agentsOk =
      fs.existsSync(agentsMdPath) &&
      hasIntactMarkers(fs.readFileSync(agentsMdPath, "utf8"), "html");
    checks.push({
      name: "freebuff:instructions",
      status: agentsOk ? "pass" : "fail",
      detail: agentsOk
        ? "AGENTS.md has intact OneConnect markers (takes precedence over CLAUDE.md in Freebuff)"
        : "AGENTS.md is missing or lacks OneConnect markers",
      ...(agentsOk ? {} : { fix: 'Run "oneconnect init --tools freebuff".' }),
    });

    const skillPath = path.join(
      projectDir,
      ".agents",
      "skills",
      "resume-handoff",
      "SKILL.md",
    );
    const skillText = fs.existsSync(skillPath)
      ? fs.readFileSync(skillPath, "utf8")
      : "";
    const skillOk =
      skillText.includes("name: resume-handoff") &&
      skillText.includes("freebuff");
    checks.push({
      name: "freebuff:skill",
      status: skillOk ? "pass" : "fail",
      detail: skillOk
        ? ".agents/skills/resume-handoff/SKILL.md present (invoke via /skill:resume-handoff or trigger phrase)"
        : ".agents/skills/resume-handoff/SKILL.md is missing or outdated",
      ...(skillOk ? {} : { fix: 'Run "oneconnect init --tools freebuff".' }),
    });

    const mcpPath = path.join(projectDir, ".agents", "mcp.json");
    if (fs.existsSync(mcpPath)) {
      try {
        JSON.parse(fs.readFileSync(mcpPath, "utf8"));
        checks.push({
          name: "freebuff:mcp",
          status: "pass",
          detail:
            ".agents/mcp.json is valid JSON (Freebuff prompts to trust local .agents/mcp.json on first run)",
        });
      } catch {
        checks.push({
          name: "freebuff:mcp",
          status: "fail",
          detail: ".agents/mcp.json contains invalid JSON",
          fix: "Fix JSON syntax in .agents/mcp.json.",
        });
      }
    }

    return checks;
  },
  setupNotice(_ctx: AdapterContext, options: { mcp: boolean }): SetupNotice {
    const mcpNote = options.mcp
      ? " Approve the local .agents/mcp.json trust prompt on first run."
      : "";
    return {
      status: "action_required",
      message: `In Freebuff Desktop, approve hooks in Settings > Hooks to enable auto-checkpoints (project hook file format is unverified).${mcpNote}`,
    };
  },
  status: "partial",
  notes:
    "Relies on AGENTS.md and .agents/skills/resume-handoff/SKILL.md (/skill:resume-handoff). Freebuff Desktop requires approving hooks in Settings > Hooks; project hook file format is unverified.",
};
