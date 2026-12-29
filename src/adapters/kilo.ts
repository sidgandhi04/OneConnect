import fs from "node:fs";
import path from "node:path";
import { makeMcpLocalKeyFileWrite } from "./mcp-helpers.js";
import { buildToolPlugin } from "./templates/js-plugin.js";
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
  SetupNotice,
} from "./types.js";

const KILO_RULE_PATH = ".kilo/rules/oneconnect.md";
const KILO_PLUGIN_PATH = ".kilo/plugins/oneconnect.js";

function resolveKiloConfigPath(projectDir: string): string {
  const dotKilo = path.join(projectDir, ".kilo", "kilo.jsonc");
  const rootKilo = path.join(projectDir, "kilo.jsonc");
  return fs.existsSync(dotKilo)
    ? ".kilo/kilo.jsonc"
    : fs.existsSync(rootKilo)
      ? "kilo.jsonc"
      : ".kilo/kilo.jsonc";
}

export function mergeKiloInstructions(
  existing: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...existing };
  const instructions = Array.isArray(existing.instructions)
    ? [...(existing.instructions as unknown[])]
    : [];
  if (!instructions.includes(KILO_RULE_PATH)) {
    instructions.push(KILO_RULE_PATH);
  }
  next.instructions = instructions;
  return next;
}

export function unmergeKiloInstructions(
  existing: Record<string, unknown>,
): Record<string, unknown> | null {
  const next: Record<string, unknown> = { ...existing };
  if (Array.isArray(next.instructions)) {
    const remaining = (next.instructions as unknown[]).filter(
      (entry) => entry !== KILO_RULE_PATH,
    );
    if (remaining.length === 0) {
      delete next.instructions;
    } else {
      next.instructions = remaining;
    }
  }
  return Object.keys(next).length === 0 ? null : next;
}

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
    const configTarget = resolveKiloConfigPath(ctx.projectDir);
    const writes: FileWrite[] = [
      {
        path: KILO_RULE_PATH,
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
      {
        path: KILO_PLUGIN_PATH,
        content: buildToolPlugin("kilo"),
        mode: "replace",
      },
      {
        path: configTarget,
        content: JSON.stringify(mergeKiloInstructions({}), null, 2) + "\n",
        mode: "json-merge",
        mergeJson: mergeKiloInstructions,
        unmergeJson: unmergeKiloInstructions,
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
    return [makeMcpLocalKeyFileWrite(resolveKiloConfigPath(ctx.projectDir), "kilo")];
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

    const pluginPath = path.join(projectDir, KILO_PLUGIN_PATH);
    const pluginOk =
      fs.existsSync(pluginPath) &&
      fs.readFileSync(pluginPath, "utf8").includes('"kilo"');
    checks.push({
      name: "kilo:plugin",
      status: pluginOk ? "pass" : "fail",
      detail: pluginOk
        ? ".kilo/plugins/oneconnect.js present for auto-checkpoints (tool.execute.after, session.idle)"
        : ".kilo/plugins/oneconnect.js is missing",
      ...(pluginOk ? {} : { fix: 'Run "oneconnect init --tools kilo".' }),
    });

    const configRel = resolveKiloConfigPath(projectDir);
    const configAbs = path.join(projectDir, configRel);
    if (fs.existsSync(configAbs)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(configAbs, "utf8")) as Record<
          string,
          unknown
        >;
        const hasInstr =
          Array.isArray(parsed.instructions) &&
          parsed.instructions.includes(KILO_RULE_PATH);
        checks.push({
          name: "kilo:instructions",
          status: hasInstr ? "pass" : "warn",
          detail: hasInstr
            ? `${configRel} registers ${KILO_RULE_PATH} in instructions`
            : `${configRel} does not list ${KILO_RULE_PATH} in instructions`,
          ...(hasInstr ? {} : { fix: 'Run "oneconnect init --tools kilo".' }),
        });
      } catch {
        checks.push({
          name: "kilo:instructions",
          status: "warn",
          detail: `${configRel} is not strict JSON (comments/JSONC); verify instructions includes ${KILO_RULE_PATH}`,
        });
      }
    }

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
  setupNotice(_ctx: AdapterContext, options: { mcp: boolean }): SetupNotice {
    return {
      status: "ready",
      message: `Good to go — no extra setup required${options.mcp ? " (MCP configured)" : ""}. Reload/restart Kilo Code if already open so the auto-checkpoint plugin loads.`,
    };
  },
  status: "full",
  notes:
    "Targets .kilo/ (rules, commands, skills, plugins/oneconnect.js) with --agent kilo baked in and registers instructions in kilo.jsonc; updates legacy .kilocode/ only when detected.",
};
