import fs from "node:fs";
import path from "node:path";
import { makeMcpLocalKeyFileWrite } from "./mcp-helpers.js";
import {
  OPENCODE_COMMAND_RESUME_HANDOFF,
  OPENCODE_SKILL_RESUME_HANDOFF,
} from "./templates/opencode.js";
import type {
  Adapter,
  AdapterContext,
  DoctorCheck,
  FileWrite,
} from "./types.js";

export const opencodeAdapter: Adapter = {
  id: "opencode",
  displayName: "OpenCode",
  detect(projectDir: string): boolean {
    return (
      fs.existsSync(path.join(projectDir, ".opencode")) ||
      fs.existsSync(path.join(projectDir, "opencode.json")) ||
      fs.existsSync(path.join(projectDir, "opencode.jsonc"))
    );
  },
  files(_ctx: AdapterContext): FileWrite[] {
    return [
      {
        path: ".opencode/commands/resume-handoff.md",
        content: OPENCODE_COMMAND_RESUME_HANDOFF,
        mode: "replace",
      },
      {
        path: ".opencode/skills/resume-handoff/SKILL.md",
        content: OPENCODE_SKILL_RESUME_HANDOFF,
        mode: "replace",
      },
    ];
  },
  mcp(ctx: AdapterContext): FileWrite[] {
    const dotPath = path.join(ctx.projectDir, ".opencode", "opencode.json");
    const target = fs.existsSync(dotPath)
      ? ".opencode/opencode.json"
      : "opencode.json";
    return [makeMcpLocalKeyFileWrite(target, "opencode")];
  },
  doctor(projectDir: string): DoctorCheck[] {
    const checks: DoctorCheck[] = [];

    const cmdPath = path.join(
      projectDir,
      ".opencode",
      "commands",
      "resume-handoff.md",
    );
    const cmdOk =
      fs.existsSync(cmdPath) &&
      fs.readFileSync(cmdPath, "utf8").includes("--agent opencode");
    checks.push({
      name: "opencode:command",
      status: cmdOk ? "pass" : "fail",
      detail: cmdOk
        ? ".opencode/commands/resume-handoff.md present with baked-in --agent opencode"
        : ".opencode/commands/resume-handoff.md is missing or lacks --agent opencode",
      ...(cmdOk ? {} : { fix: 'Run "oneconnect init --tools opencode".' }),
    });

    const skillPath = path.join(
      projectDir,
      ".opencode",
      "skills",
      "resume-handoff",
      "SKILL.md",
    );
    const skillOk =
      fs.existsSync(skillPath) &&
      fs.readFileSync(skillPath, "utf8").includes("--agent opencode");
    checks.push({
      name: "opencode:skill",
      status: skillOk ? "pass" : "fail",
      detail: skillOk
        ? ".opencode/skills/resume-handoff/SKILL.md present with baked-in --agent opencode"
        : ".opencode/skills/resume-handoff/SKILL.md is missing or lacks --agent opencode",
      ...(skillOk ? {} : { fix: 'Run "oneconnect init --tools opencode".' }),
    });

    const jsonConfigPath = path.join(projectDir, "opencode.json");
    if (fs.existsSync(jsonConfigPath)) {
      try {
        JSON.parse(fs.readFileSync(jsonConfigPath, "utf8"));
        checks.push({
          name: "opencode:config",
          status: "pass",
          detail: "opencode.json is valid JSON",
        });
      } catch {
        checks.push({
          name: "opencode:config",
          status: "fail",
          detail: "opencode.json contains invalid JSON",
          fix: "Fix JSON syntax in opencode.json.",
        });
      }
    }

    return checks;
  },
  status: "full",
  notes:
    "Relies on AGENTS.md for standing instructions and installs .opencode/commands/resume-handoff.md and .opencode/skills/resume-handoff/SKILL.md with --agent opencode.",
};
