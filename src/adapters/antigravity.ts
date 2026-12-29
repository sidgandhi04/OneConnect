import fs from "node:fs";
import path from "node:path";
import { CLI_BIN } from "../meta.js";
import { hasIntactMarkers } from "./markers.js";
import { makeMcpServersFileWrite } from "./mcp-helpers.js";
import { buildInstructionSnippet } from "./templates/agents-md.js";
import { ANTIGRAVITY_RULE_ONECONNECT } from "./templates/antigravity.js";
import { SHARED_DOT_AGENTS_SKILL } from "./templates/dot-agents-skill.js";
import type {
  Adapter,
  AdapterContext,
  DoctorCheck,
  FileWrite,
  SetupNotice,
} from "./types.js";

const ANTIGRAVITY_EDIT_MATCHER =
  "write_to_file|replace_file_content|multi_replace_file_content|edit_file|write_file";

export function mergeAntigravityHooks(
  existing: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...existing,
    oneconnect: {
      PostToolUse: [
        {
          matcher: ANTIGRAVITY_EDIT_MATCHER,
          hooks: [
            {
              type: "command",
              command: `${CLI_BIN} hook antigravity --event PostToolUse`,
              timeout: 10,
            },
          ],
        },
      ],
      Stop: [
        {
          type: "command",
          command: `${CLI_BIN} hook antigravity --event Stop`,
          timeout: 10,
        },
      ],
    },
  };
}

export function unmergeAntigravityHooks(
  existing: Record<string, unknown>,
): Record<string, unknown> | null {
  const next: Record<string, unknown> = { ...existing };
  delete next.oneconnect;
  return Object.keys(next).length === 0 ? null : next;
}

export const antigravityAdapter: Adapter = {
  id: "antigravity",
  displayName: "Antigravity",
  detect(projectDir: string): boolean {
    return (
      fs.existsSync(path.join(projectDir, ".agents")) ||
      fs.existsSync(path.join(projectDir, ".agent")) ||
      fs.existsSync(path.join(projectDir, "GEMINI.md"))
    );
  },
  files(ctx: AdapterContext): FileWrite[] {
    const writes: FileWrite[] = [
      {
        path: ".agents/rules/oneconnect.md",
        content: ANTIGRAVITY_RULE_ONECONNECT,
        mode: "replace",
      },
      {
        path: ".agents/skills/resume-handoff/SKILL.md",
        content: SHARED_DOT_AGENTS_SKILL,
        mode: "replace",
      },
      {
        path: ".agents/hooks.json",
        content: JSON.stringify(mergeAntigravityHooks({}), null, 2) + "\n",
        mode: "json-merge",
        mergeJson: mergeAntigravityHooks,
        unmergeJson: unmergeAntigravityHooks,
      },
    ];

    if (fs.existsSync(path.join(ctx.projectDir, "GEMINI.md"))) {
      writes.push({
        path: "GEMINI.md",
        content: buildInstructionSnippet("antigravity"),
        mode: "markers",
        markerStyle: "html",
      });
    }

    return writes;
  },
  mcp(_ctx: AdapterContext): FileWrite[] {
    return [makeMcpServersFileWrite(".agents/mcp_config.json", "antigravity")];
  },
  doctor(projectDir: string): DoctorCheck[] {
    const checks: DoctorCheck[] = [];

    const rulePath = path.join(projectDir, ".agents", "rules", "oneconnect.md");
    const ruleOk =
      fs.existsSync(rulePath) &&
      fs.readFileSync(rulePath, "utf8").includes("--agent antigravity");
    checks.push({
      name: "antigravity:rule",
      status: ruleOk ? "pass" : "fail",
      detail: ruleOk
        ? ".agents/rules/oneconnect.md present with baked-in --agent antigravity"
        : ".agents/rules/oneconnect.md is missing or lacks --agent antigravity",
      ...(ruleOk
        ? {}
        : { fix: 'Run "oneconnect init --tools antigravity".' }),
    });

    const geminiPath = path.join(projectDir, "GEMINI.md");
    if (fs.existsSync(geminiPath)) {
      const geminiOk = hasIntactMarkers(
        fs.readFileSync(geminiPath, "utf8"),
        "html",
      );
      checks.push({
        name: "antigravity:gemini-md",
        status: geminiOk ? "pass" : "fail",
        detail: geminiOk
          ? "GEMINI.md has intact OneConnect markers"
          : "GEMINI.md exists without OneConnect markers",
        ...(geminiOk
          ? {}
          : { fix: 'Run "oneconnect init --tools antigravity".' }),
      });
    }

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
      skillText.includes("description:");
    checks.push({
      name: "antigravity:skill",
      status: skillOk ? "pass" : "fail",
      detail: skillOk
        ? ".agents/skills/resume-handoff/SKILL.md present with required frontmatter"
        : ".agents/skills/resume-handoff/SKILL.md is missing or lacks frontmatter",
      ...(skillOk
        ? {}
        : { fix: 'Run "oneconnect init --tools antigravity".' }),
    });

    const hooksPath = path.join(projectDir, ".agents", "hooks.json");
    if (!fs.existsSync(hooksPath)) {
      checks.push({
        name: "antigravity:hooks",
        status: "fail",
        detail: ".agents/hooks.json is missing",
        fix: 'Run "oneconnect init --tools antigravity".',
      });
    } else {
      try {
        const parsed = JSON.parse(fs.readFileSync(hooksPath, "utf8")) as Record<
          string,
          unknown
        >;
        const oc =
          parsed.oneconnect &&
          typeof parsed.oneconnect === "object" &&
          !Array.isArray(parsed.oneconnect)
            ? (parsed.oneconnect as Record<string, unknown>)
            : null;
        const ok = Boolean(
          oc &&
            Array.isArray(oc.PostToolUse) &&
            oc.PostToolUse.length > 0 &&
            Array.isArray(oc.Stop) &&
            oc.Stop.length > 0,
        );
        checks.push({
          name: "antigravity:hooks",
          status: ok ? "pass" : "fail",
          detail: ok
            ? ".agents/hooks.json has OneConnect PostToolUse and Stop hooks"
            : ".agents/hooks.json is missing OneConnect PostToolUse/Stop hooks",
          ...(ok
            ? {}
            : { fix: 'Run "oneconnect init --tools antigravity".' }),
        });
      } catch {
        checks.push({
          name: "antigravity:hooks",
          status: "fail",
          detail: ".agents/hooks.json contains invalid JSON",
          fix: 'Fix JSON syntax in .agents/hooks.json and re-run "oneconnect init --tools antigravity".',
        });
      }
    }

    if (fs.existsSync(path.join(projectDir, ".agent"))) {
      checks.push({
        name: "antigravity:legacy",
        status: "warn",
        detail:
          "Legacy .agent/ folder detected alongside .agents/; Antigravity prefers .agents/ for new customizations",
      });
    }

    return checks;
  },
  setupNotice(_ctx: AdapterContext, options: { mcp: boolean }): SetupNotice {
    return {
      status: "ready",
      message: `Good to go — rule, skill & hooks configured${options.mcp ? " (MCP configured)" : ""}, no extra setup required. Reload the IDE if already open.`,
    };
  },
  status: "full",
  notes:
    "Writes .agents/rules/oneconnect.md (--agent antigravity), .agents/skills/resume-handoff/SKILL.md, .agents/hooks.json (PostToolUse, Stop), and GEMINI.md markers if present.",
};
