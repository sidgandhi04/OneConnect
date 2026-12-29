import fs from "node:fs";
import path from "node:path";
import { CLI_BIN } from "../meta.js";
import { hasIntactMarkers } from "./markers.js";
import { makeMcpServersFileWrite } from "./mcp-helpers.js";
import { buildInstructionSnippet } from "./templates/agents-md.js";
import { CLAUDE_SKILL_RESUME_HANDOFF } from "./templates/claude-code.js";
import type {
  Adapter,
  AdapterContext,
  DoctorCheck,
  FileWrite,
  SetupNotice,
} from "./types.js";

const HOOK_CMD_PREFIX = `${CLI_BIN} hook claude-code`;

interface ClaudeHookEntry {
  type?: string;
  command?: string;
  timeout?: number;
}

interface ClaudeHookMatcherGroup {
  matcher?: string;
  hooks?: ClaudeHookEntry[];
}

function isOneConnectHookGroup(group: unknown): boolean {
  if (!group || typeof group !== "object") return false;
  const hooks = (group as ClaudeHookMatcherGroup).hooks;
  if (!Array.isArray(hooks) || hooks.length === 0) return false;
  return hooks.every(
    (h) =>
      h &&
      typeof h === "object" &&
      typeof h.command === "string" &&
      h.command.startsWith(HOOK_CMD_PREFIX),
  );
}

function stripOneConnectFromGroup(
  group: unknown,
): ClaudeHookMatcherGroup | null {
  if (!group || typeof group !== "object") return null;
  const g = group as ClaudeHookMatcherGroup;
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

function upsertEventHook(
  hooksObj: Record<string, unknown>,
  event: string,
  matcher: string,
  command: string,
): void {
  const existingList = Array.isArray(hooksObj[event])
    ? (hooksObj[event] as unknown[])
    : [];
  const filtered = existingList
    .map(stripOneConnectFromGroup)
    .filter((g): g is ClaudeHookMatcherGroup => g !== null);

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
  hooksObj[event] = filtered;
}

export function mergeClaudeSettings(
  existing: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...existing };
  const existingHooks =
    existing.hooks &&
    typeof existing.hooks === "object" &&
    !Array.isArray(existing.hooks)
      ? { ...(existing.hooks as Record<string, unknown>) }
      : {};

  upsertEventHook(
    existingHooks,
    "PostToolUse",
    "Edit|Write",
    `${HOOK_CMD_PREFIX} --event PostToolUse`,
  );
  upsertEventHook(
    existingHooks,
    "Stop",
    "",
    `${HOOK_CMD_PREFIX} --event Stop`,
  );
  upsertEventHook(
    existingHooks,
    "SessionEnd",
    "",
    `${HOOK_CMD_PREFIX} --event SessionEnd`,
  );

  next.hooks = existingHooks;
  return next;
}

export function unmergeClaudeSettings(
  existing: Record<string, unknown>,
): Record<string, unknown> | null {
  const next: Record<string, unknown> = { ...existing };
  if (
    !next.hooks ||
    typeof next.hooks !== "object" ||
    Array.isArray(next.hooks)
  ) {
    return next;
  }

  const hooksObj = { ...(next.hooks as Record<string, unknown>) };
  for (const event of ["PostToolUse", "Stop", "SessionEnd"]) {
    if (!Array.isArray(hooksObj[event])) continue;
    const remaining = (hooksObj[event] as unknown[])
      .map(stripOneConnectFromGroup)
      .filter((g): g is ClaudeHookMatcherGroup => g !== null);
    if (remaining.length === 0) {
      delete hooksObj[event];
    } else {
      hooksObj[event] = remaining;
    }
  }

  if (Object.keys(hooksObj).length === 0) {
    delete next.hooks;
  } else {
    next.hooks = hooksObj;
  }

  if (Object.keys(next).length === 0) {
    return null;
  }
  return next;
}

function findAncestorClaudeFile(projectDir: string): string | null {
  let current = path.dirname(path.resolve(projectDir));
  const root = path.parse(current).root;
  while (true) {
    for (const rel of ["CLAUDE.md", path.join(".claude", "CLAUDE.md"), "CLAUDE.local.md"]) {
      const candidate = path.join(current, rel);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    if (current === root) break;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function findProjectInstructionFile(projectDir: string): string | null {
  for (const rel of [
    "CLAUDE.md",
    path.join(".claude", "CLAUDE.md"),
    "CLAUDE.local.md",
  ]) {
    if (fs.existsSync(path.join(projectDir, rel))) {
      return rel.replace(/\\/g, "/");
    }
  }
  return null;
}

function hasOneConnectHookForEvent(
  hooksObj: Record<string, unknown>,
  event: string,
): boolean {
  const list = hooksObj[event];
  if (!Array.isArray(list)) return false;
  return list.some((group) => {
    if (!group || typeof group !== "object") return false;
    const hooks = (group as ClaudeHookMatcherGroup).hooks;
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

export const claudeCodeAdapter: Adapter = {
  id: "claude-code",
  displayName: "Claude Code",
  detect(projectDir: string): boolean {
    return (
      fs.existsSync(path.join(projectDir, "CLAUDE.md")) ||
      fs.existsSync(path.join(projectDir, ".claude", "CLAUDE.md")) ||
      fs.existsSync(path.join(projectDir, "CLAUDE.local.md")) ||
      fs.existsSync(path.join(projectDir, ".claude"))
    );
  },
  files(ctx: AdapterContext): FileWrite[] {
    const writes: FileWrite[] = [];
    const instructionFile = findProjectInstructionFile(ctx.projectDir);

    // Claude Code ignores AGENTS.md whenever CLAUDE.md / .claude/CLAUDE.md / CLAUDE.local.md exists.
    // If one exists, insert the marker block with --agent claude-code baked in; otherwise rely on AGENTS.md.
    if (instructionFile) {
      writes.push({
        path: instructionFile,
        content: buildInstructionSnippet("claude-code"),
        mode: "markers",
        markerStyle: "html",
      });
    }

    writes.push({
      path: ".claude/skills/resume-handoff/SKILL.md",
      content: CLAUDE_SKILL_RESUME_HANDOFF,
      mode: "replace",
    });

    writes.push({
      path: ".claude/settings.json",
      content: JSON.stringify(mergeClaudeSettings({}), null, 2) + "\n",
      mode: "json-merge",
      mergeJson: mergeClaudeSettings,
      unmergeJson: unmergeClaudeSettings,
    });

    return writes;
  },
  mcp(_ctx: AdapterContext): FileWrite[] {
    return [makeMcpServersFileWrite(".mcp.json", "claude-code")];
  },
  doctor(projectDir: string): DoctorCheck[] {
    const checks: DoctorCheck[] = [];
    const instructionFile = findProjectInstructionFile(projectDir);

    if (instructionFile) {
      const content = fs.readFileSync(path.join(projectDir, instructionFile), "utf8");
      const ok =
        hasIntactMarkers(content, "html") || content.includes("@AGENTS.md");
      checks.push({
        name: `claude-code:instructions`,
        status: ok ? "pass" : "fail",
        detail: ok
          ? `${instructionFile} has intact OneConnect instructions`
          : `${instructionFile} exists (which overrides AGENTS.md in Claude Code) without OneConnect markers or @AGENTS.md`,
        ...(ok
          ? {}
          : { fix: 'Run "oneconnect init --tools claude-code" to insert OneConnect markers.' }),
      });
    } else {
      const ancestor = findAncestorClaudeFile(projectDir);
      if (ancestor) {
        checks.push({
          name: "claude-code:instructions",
          status: "warn",
          detail: `Ancestor ${ancestor} exists; Claude Code may ignore project AGENTS.md`,
          fix: "Create a project CLAUDE.md (with @AGENTS.md or OneConnect markers) if Claude Code skips AGENTS.md.",
        });
      } else {
        checks.push({
          name: "claude-code:instructions",
          status: "pass",
          detail: "No CLAUDE.md/CLAUDE.local.md present; Claude Code (v2.1.277+) falls back to AGENTS.md",
        });
      }
    }

    const skillPath = path.join(
      projectDir,
      ".claude",
      "skills",
      "resume-handoff",
      "SKILL.md",
    );
    const skillOk =
      fs.existsSync(skillPath) &&
      fs.readFileSync(skillPath, "utf8").includes("--agent claude-code");
    checks.push({
      name: "claude-code:skill",
      status: skillOk ? "pass" : "fail",
      detail: skillOk
        ? ".claude/skills/resume-handoff/SKILL.md present with baked-in --agent claude-code"
        : ".claude/skills/resume-handoff/SKILL.md is missing or lacks --agent claude-code",
      ...(skillOk
        ? {}
        : { fix: 'Run "oneconnect init --tools claude-code".' }),
    });

    const settingsPath = path.join(projectDir, ".claude", "settings.json");
    if (!fs.existsSync(settingsPath)) {
      checks.push({
        name: "claude-code:hooks",
        status: "fail",
        detail: ".claude/settings.json is missing",
        fix: 'Run "oneconnect init --tools claude-code" to configure hooks.',
      });
    } else {
      try {
        const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8")) as Record<
          string,
          unknown
        >;
        const hooksObj =
          parsed.hooks &&
          typeof parsed.hooks === "object" &&
          !Array.isArray(parsed.hooks)
            ? (parsed.hooks as Record<string, unknown>)
            : {};
        const hasPost = hasOneConnectHookForEvent(hooksObj, "PostToolUse");
        const hasStop = hasOneConnectHookForEvent(hooksObj, "Stop");
        const ok = hasPost && hasStop;
        checks.push({
          name: "claude-code:hooks",
          status: ok ? "pass" : "fail",
          detail: ok
            ? ".claude/settings.json has OneConnect PostToolUse and Stop hooks"
            : `.claude/settings.json is missing OneConnect hooks (${!hasPost ? "PostToolUse " : ""}${!hasStop ? "Stop" : ""})`,
          ...(ok
            ? {}
            : { fix: 'Run "oneconnect init --tools claude-code".' }),
        });
      } catch {
        checks.push({
          name: "claude-code:hooks",
          status: "fail",
          detail: ".claude/settings.json contains invalid JSON",
          fix: "Fix JSON syntax in .claude/settings.json and re-run \"oneconnect init --tools claude-code\".",
        });
      }
    }

    return checks;
  },
  setupNotice(_ctx: AdapterContext, options: { mcp: boolean }): SetupNotice {
    return {
      status: "ready",
      message: `Good to go — hooks & skill configured${options.mcp ? " (MCP configured)" : ""}, no extra setup required. Restart Claude Code if already open.`,
    };
  },
  status: "full",
  notes:
    "Writes CLAUDE.md/.claude/CLAUDE.md/CLAUDE.local.md markers when present (otherwise relies on AGENTS.md), .claude/skills/resume-handoff/SKILL.md, and .claude/settings.json hooks (PostToolUse, Stop, SessionEnd).",
};

export { isOneConnectHookGroup };
