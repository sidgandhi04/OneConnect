import fs from "node:fs";
import path from "node:path";
import { makeMcpLocalKeyFileWrite } from "./mcp-helpers.js";
import {
  KILO_COMMAND_RESUME_HANDOFF,
  KILO_RULE_ONECONNECT,
  KILO_SKILL_RESUME_HANDOFF,
} from "./templates/kilo.js";
import type {
  Adapter,
  AdapterContext,
  DoctorCheck,
  FileWrite,
} from "./types.js";

function hasLegacyKilocode(projectDir: string): boolean {
  return (
    fs.existsSync(path.join(projectDir, ".kilocode")) ||
    fs.existsSync(path.join(projectDir, ".kilocode", "rules")) ||
    fs.existsSync(path.join(projectDir, ".kilocode", "workflows"))
  );
}

export const kiloAdapter: Adapter = {
  id: "kilo",
  displayName: "Kilo Code",
  detect(projectDir: string): boolean {
    return (
      fs.existsSync(path.join(projectDir, ".kilo")) ||
      fs.existsSync(path.join(projectDir, "kilo.jsonc")) ||
      fs.existsSync(path.join(projectDir, ".kilo", "kilo.jsonc")) ||
      hasLegacyKilocode(projectDir)
    );
  },
  files(ctx: AdapterContext): FileWrite[] {
    const writes: FileWrite[] = [
      {
        path: ".kilo/rules/oneconnect.md",
        content: KILO_RULE_ONECONNECT,
        mode: "replace",
      },
      {
        path: ".kilo/commands/resume-handoff.md",
        content: KILO_COMMAND_RESUME_HANDOFF,
        mode: "replace",
      },
      {
        path: ".kilo/skills/resume-handoff/SKILL.md",
        content: KILO_SKILL_RESUME_HANDOFF,
        mode: "replace",
      },
    ];

    if (hasLegacyKilocode(ctx.projectDir)) {
      writes.push(
        {
          path: ".kilocode/rules/oneconnect.md",
          content: KILO_RULE_ONECONNECT,
          mode: "replace",
        },
        {
          path: ".kilocode/workflows/resume-handoff.md",
          content: KILO_COMMAND_RESUME_HANDOFF,
          mode: "replace",
        },
      );
    }

    return writes;
  },
  mcp(ctx: AdapterContext): FileWrite[] {
    const dotKilo = path.join(ctx.projectDir, ".kilo", "kilo.jsonc");
    const rootKilo = path.join(ctx.projectDir, "kilo.jsonc");
    const target = fs.existsSync(dotKilo)
      ? ".kilo/kilo.jsonc"
      : fs.existsSync(rootKilo)
        ? "kilo.jsonc"
        : ".kilo/kilo.jsonc";
    return [makeMcpLocalKeyFileWrite(target, "kilo")];
  },
  doctor(projectDir: string): DoctorCheck[] {
    const checks: DoctorCheck[] = [];

    const rulePath = path.join(projectDir, ".kilo", "rules", "oneconnect.md");
    const ruleOk =
      fs.existsSync(rulePath) &&
      fs.readFileSync(rulePath, "utf8").includes("--agent kilo");
    checks.push({
      name: "kilo:rule",
      status: ruleOk ? "pass" : "fail",
      detail: ruleOk
        ? ".kilo/rules/oneconnect.md present with baked-in --agent kilo"
        : ".kilo/rules/oneconnect.md is missing or lacks --agent kilo",
      ...(ruleOk ? {} : { fix: 'Run "oneconnect init --tools kilo".' }),
    });

    const cmdPath = path.join(
      projectDir,
      ".kilo",
      "commands",
      "resume-handoff.md",
    );
    const cmdOk =
      fs.existsSync(cmdPath) &&
      fs.readFileSync(cmdPath, "utf8").includes("--agent kilo");
    checks.push({
      name: "kilo:command",
      status: cmdOk ? "pass" : "fail",
      detail: cmdOk
        ? ".kilo/commands/resume-handoff.md present with baked-in --agent kilo"
        : ".kilo/commands/resume-handoff.md is missing or lacks --agent kilo",
      ...(cmdOk ? {} : { fix: 'Run "oneconnect init --tools kilo".' }),
    });

    const skillPath = path.join(
      projectDir,
      ".kilo",
      "skills",
      "resume-handoff",
      "SKILL.md",
    );
    const skillOk =
      fs.existsSync(skillPath) &&
      fs.readFileSync(skillPath, "utf8").includes("--agent kilo");
    checks.push({
      name: "kilo:skill",
      status: skillOk ? "pass" : "fail",
      detail: skillOk
        ? ".kilo/skills/resume-handoff/SKILL.md present with baked-in --agent kilo"
        : ".kilo/skills/resume-handoff/SKILL.md is missing or lacks --agent kilo",
      ...(skillOk ? {} : { fix: 'Run "oneconnect init --tools kilo".' }),
    });

    if (hasLegacyKilocode(projectDir)) {
      const legacyRule = path.join(
        projectDir,
        ".kilocode",
        "rules",
        "oneconnect.md",
      );
      const legacyOk =
        fs.existsSync(legacyRule) &&
        fs.readFileSync(legacyRule, "utf8").includes("--agent kilo");
      checks.push({
        name: "kilo:legacy",
        status: legacyOk ? "pass" : "warn",
        detail: legacyOk
          ? "Legacy .kilocode/ layout detected and updated alongside .kilo/"
          : "Legacy .kilocode/ directory detected without OneConnect files",
        ...(legacyOk ? {} : { fix: 'Run "oneconnect init --tools kilo".' }),
      });
    }

    if (
      fs.existsSync(path.join(projectDir, "kilo.jsonc")) &&
      fs.existsSync(path.join(projectDir, ".kilo", "kilo.jsonc"))
    ) {
      checks.push({
        name: "kilo:config-precedence",
        status: "warn",
        detail:
          "Both kilo.jsonc and .kilo/kilo.jsonc exist; .kilo/kilo.jsonc takes precedence in Kilo Code",
      });
    }

    return checks;
  },
  status: "full",
  notes:
    "Targets .kilo/ (rules, commands, skills) with --agent kilo baked in; updates legacy .kilocode/ only when detected. No hooks support in Kilo Code.",
};
