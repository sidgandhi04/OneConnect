import fs from "node:fs";
import path from "node:path";
import { CLI_BIN } from "../meta.js";
import { hasIntactMarkers } from "./markers.js";
import { buildInstructionSnippet } from "./templates/agents-md.js";
import { SHARED_DOT_AGENTS_SKILL } from "./templates/dot-agents-skill.js";
import type {
  Adapter,
  AdapterContext,
  DoctorCheck,
  FileWrite,
  SetupNotice,
} from "./types.js";

const HOOK_CMD_PREFIX = `${CLI_BIN} hook codex`;

interface CodexHookEntry {
  type?: string;
  command?: string;
  timeout?: number;
}

interface CodexHookMatcherGroup {
  matcher?: string;
  hooks?: CodexHookEntry[];
}

function stripOneConnectFromGroup(
  group: unknown,
): CodexHookMatcherGroup | null {
  if (!group || typeof group !== "object") return null;
  const g = group as CodexHookMatcherGroup;
  if (!Array.isArray(g.hooks)) return g;
  const remaining = g.hooks.filter(
    (h) =>
      !(
        h &&
        typeof h === "object" &&
        typeof h.command === "string" &&
        h.command.startsWith(HOOK_CMD_PREFIX)
      ),
  );
  if (remaining.length === 0) return null;
  return { ...g, hooks: remaining };
}

function upsertCodexEvent(
  rootObj: Record<string, unknown>,
  event: string,
  matcher: string,
  command: string,
): void {
  const existingList = Array.isArray(rootObj[event])
    ? (rootObj[event] as unknown[])
    : [];
  const filtered = existingList
    .map(stripOneConnectFromGroup)
    .filter((g): g is CodexHookMatcherGroup => g !== null);

  filtered.push({
    matcher,
    hooks: [
      {
        type: "command",
        command,
        timeout: 10,
      },
    ],
  });
  rootObj[event] = filtered;
}

export function mergeCodexHooks(
  existing: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...existing };
  upsertCodexEvent(
    next,
    "PostToolUse",
    ".*",
    `${HOOK_CMD_PREFIX} --event PostToolUse`,
  );
  upsertCodexEvent(next, "Stop", ".*", `${HOOK_CMD_PREFIX} --event Stop`);
  upsertCodexEvent(
    next,
    "SessionEnd",
    ".*",
    `${HOOK_CMD_PREFIX} --event SessionEnd`,
  );
  return next;
}

export function unmergeCodexHooks(
  existing: Record<string, unknown>,
): Record<string, unknown> | null {
  const next: Record<string, unknown> = { ...existing };
  for (const event of ["PostToolUse", "Stop", "SessionEnd"]) {
    if (!Array.isArray(next[event])) continue;
    const remaining = (next[event] as unknown[])
      .map(stripOneConnectFromGroup)
      .filter((g): g is CodexHookMatcherGroup => g !== null);
    if (remaining.length === 0) {
      delete next[event];
    } else {
      next[event] = remaining;
    }
  }
  return Object.keys(next).length === 0 ? null : next;
}

function hasOneConnectCodexHook(
  rootObj: Record<string, unknown>,
  event: string,
): boolean {
  const list = rootObj[event];
  if (!Array.isArray(list)) return false;
  return list.some((group) => {
    if (!group || typeof group !== "object") return false;
    const hooks = (group as CodexHookMatcherGroup).hooks;
    if (!Array.isArray(hooks)) return false;
    return hooks.some(
      (h) =>
        h &&
        typeof h === "object" &&
        typeof h.command === "string" &&
        h.command.startsWith(`${HOOK_CMD_PREFIX} --event ${event}`),
    );
  });
}

function hasNonEmptyOverride(projectDir: string): boolean {
  const overridePath = path.join(projectDir, "AGENTS.override.md");
  if (!fs.existsSync(overridePath)) return false;
  return fs.readFileSync(overridePath, "utf8").trim().length > 0;
}

export const codexAdapter: Adapter = {
  id: "codex",
  displayName: "OpenAI Codex CLI",
  detect(projectDir: string): boolean {
    return (
      fs.existsSync(path.join(projectDir, "AGENTS.override.md")) ||
      fs.existsSync(path.join(projectDir, ".codex")) ||
      fs.existsSync(path.join(projectDir, ".codex", "config.toml"))
    );
  },
  files(ctx: AdapterContext): FileWrite[] {
    const writes: FileWrite[] = [];

    if (hasNonEmptyOverride(ctx.projectDir)) {
      writes.push({
        path: "AGENTS.override.md",
        content: buildInstructionSnippet("codex"),
        mode: "markers",
        markerStyle: "html",
      });
    }

    writes.push({
      path: ".agents/skills/resume-handoff/SKILL.md",
      content: SHARED_DOT_AGENTS_SKILL,
      mode: "replace",
    });

    writes.push({
      path: ".codex/hooks.json",
      content: JSON.stringify(mergeCodexHooks({}), null, 2) + "\n",
      mode: "json-merge",
      mergeJson: mergeCodexHooks,
      unmergeJson: unmergeCodexHooks,
    });

    return writes;
  },
  mcp(_ctx: AdapterContext): FileWrite[] {
    return [
      {
        path: ".codex/config.toml",
        content: [
          "[mcp_servers.oneconnect]",
          `command = "${CLI_BIN}"`,
          'args = ["mcp", "--agent", "codex"]',
        ].join("\n"),
        mode: "markers",
        markerStyle: "hash",
      },
    ];
  },
  doctor(projectDir: string): DoctorCheck[] {
    const checks: DoctorCheck[] = [];
    const overridePath = path.join(projectDir, "AGENTS.override.md");

    if (fs.existsSync(overridePath)) {
      const content = fs.readFileSync(overridePath, "utf8");
      if (content.trim().length > 0) {
        const ok = hasIntactMarkers(content, "html");
        checks.push({
          name: "codex:instructions",
          status: ok ? "pass" : "fail",
          detail: ok
            ? "AGENTS.override.md has intact OneConnect markers (takes precedence over AGENTS.md)"
            : "Non-empty AGENTS.override.md exists without OneConnect markers; Codex will ignore AGENTS.md here",
          ...(ok ? {} : { fix: 'Run "oneconnect init --tools codex".' }),
        });
      } else {
        checks.push({
          name: "codex:instructions",
          status: "pass",
          detail: "AGENTS.override.md is empty; Codex falls back to AGENTS.md",
        });
      }
    } else {
      checks.push({
        name: "codex:instructions",
        status: "pass",
        detail: "No AGENTS.override.md present; Codex loads AGENTS.md",
      });
    }

    const skillPath = path.join(
      projectDir,
      ".agents",
      "skills",
      "resume-handoff",
      "SKILL.md",
    );
    const skillOk =
      fs.existsSync(skillPath) &&
      fs.readFileSync(skillPath, "utf8").includes("resume-handoff");
    checks.push({
      name: "codex:skill",
      status: skillOk ? "pass" : "fail",
      detail: skillOk
        ? ".agents/skills/resume-handoff/SKILL.md is present"
        : ".agents/skills/resume-handoff/SKILL.md is missing",
      ...(skillOk ? {} : { fix: 'Run "oneconnect init --tools codex".' }),
    });

    const hooksPath = path.join(projectDir, ".codex", "hooks.json");
    if (!fs.existsSync(hooksPath)) {
      checks.push({
        name: "codex:hooks",
        status: "fail",
        detail: ".codex/hooks.json is missing",
        fix: 'Run "oneconnect init --tools codex".',
      });
    } else {
      try {
        const parsed = JSON.parse(fs.readFileSync(hooksPath, "utf8")) as Record<
          string,
          unknown
        >;
        const hasPost = hasOneConnectCodexHook(parsed, "PostToolUse");
        const hasStop = hasOneConnectCodexHook(parsed, "Stop");
        const ok = hasPost && hasStop;
        checks.push({
          name: "codex:hooks",
          status: ok ? "pass" : "fail",
          detail: ok
            ? ".codex/hooks.json has OneConnect PostToolUse and Stop hooks"
            : `.codex/hooks.json is missing OneConnect hooks (${!hasPost ? "PostToolUse " : ""}${!hasStop ? "Stop" : ""})`,
          ...(ok ? {} : { fix: 'Run "oneconnect init --tools codex".' }),
        });
      } catch {
        checks.push({
          name: "codex:hooks",
          status: "fail",
          detail: ".codex/hooks.json contains invalid JSON",
          fix: 'Fix JSON syntax in .codex/hooks.json and re-run "oneconnect init --tools codex".',
        });
      }
    }

    checks.push({
      name: "codex:trust",
      status: "warn",
      detail:
        "Codex only loads project .codex/config.toml and .codex/hooks.json when this repository is marked trusted in Codex",
      fix: "Trust this project folder in Codex CLI/IDE if hooks do not fire.",
    });

    return checks;
  },
  setupNotice(_ctx: AdapterContext, options: { mcp: boolean }): SetupNotice {
    return {
      status: "action_required",
      message: `Mark this project folder as trusted in Codex so .codex/hooks.json${options.mcp ? " and .codex/config.toml" : ""} load.`,
    };
  },
  status: "full",
  notes:
    "Updates AGENTS.override.md if non-empty (else relies on AGENTS.md), installs .agents/skills/resume-handoff/SKILL.md, and merges .codex/hooks.json (requires project trust).",
};
