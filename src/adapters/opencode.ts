import fs from "node:fs";
import path from "node:path";
import { makeMcpLocalKeyFileWrite } from "./mcp-helpers.js";
import { buildToolPlugin } from "./templates/js-plugin.js";
import {
  OPENCODE_COMMAND_RESUME_HANDOFF,
  OPENCODE_SKILL_RESUME_HANDOFF,
} from "./templates/opencode.js";
import type {
  Adapter,
  AdapterContext,
  DoctorCheck,
  FileWrite,
  SetupNotice,
} from "./types.js";

const OPENCODE_PLUGIN_PATH = ".opencode/plugins/oneconnect.js";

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
      {
        path: OPENCODE_PLUGIN_PATH,
        content: buildToolPlugin("opencode"),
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

    const pluginPath = path.join(projectDir, OPENCODE_PLUGIN_PATH);
    const pluginOk =
      fs.existsSync(pluginPath) &&
      fs.readFileSync(pluginPath, "utf8").includes('"opencode"');
    checks.push({
      name: "opencode:plugin",
      status: pluginOk ? "pass" : "fail",
      detail: pluginOk
        ? ".opencode/plugins/oneconnect.js present for auto-checkpoints (tool.execute.after, session.idle)"
        : ".opencode/plugins/oneconnect.js is missing",
      ...(pluginOk ? {} : { fix: 'Run "oneconnect init --tools opencode".' }),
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
  setupNotice(_ctx: AdapterContext, options: { mcp: boolean }): SetupNotice {
    return {
      status: "ready",
      message: `Good to go — no extra setup required${options.mcp ? " (MCP configured)" : ""}. Restart OpenCode if already open so the auto-checkpoint plugin loads.`,
    };
  },
  status: "full",
  notes:
    "Relies on AGENTS.md for standing instructions and installs .opencode/commands/resume-handoff.md, .opencode/skills/resume-handoff/SKILL.md, and .opencode/plugins/oneconnect.js (auto-checkpoint plugin) with --agent opencode.",
};
