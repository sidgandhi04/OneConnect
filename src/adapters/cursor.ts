import fs from "node:fs";
import path from "node:path";
import { CLI_BIN } from "../meta.js";
import { makeMcpServersFileWrite } from "./mcp-helpers.js";
import {
  CURSOR_COMMAND_RESUME_HANDOFF,
  CURSOR_RULE_ONECONNECT,
} from "./templates/cursor.js";
import type {
  Adapter,
  AdapterContext,
  DoctorCheck,
  FileWrite,
  SetupNotice,
} from "./types.js";

const HOOK_CMD_PREFIX = `${CLI_BIN} hook cursor`;

interface CursorHookEntry {
  command?: string;
}

function isOneConnectCursorHook(entry: unknown): boolean {
  return (
    Boolean(entry) &&
    typeof entry === "object" &&
    typeof (entry as CursorHookEntry).command === "string" &&
    (entry as CursorHookEntry).command!.startsWith(HOOK_CMD_PREFIX)
  );
}

function upsertCursorHookList(
  hooksObj: Record<string, unknown>,
  event: string,
  command: string,
): void {
  const existing = Array.isArray(hooksObj[event])
    ? (hooksObj[event] as unknown[])
    : [];
  const filtered = existing.filter((e) => !isOneConnectCursorHook(e));
  filtered.push({ command });
  hooksObj[event] = filtered;
}

export function mergeCursorHooks(
  existing: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...existing };
  if (typeof next.version !== "number") {
    next.version = 1;
  }
  const existingHooks =
    existing.hooks &&
    typeof existing.hooks === "object" &&
    !Array.isArray(existing.hooks)
      ? { ...(existing.hooks as Record<string, unknown>) }
      : {};

  upsertCursorHookList(
    existingHooks,
    "afterFileEdit",
    `${HOOK_CMD_PREFIX} --event afterFileEdit`,
  );
  upsertCursorHookList(existingHooks, "stop", `${HOOK_CMD_PREFIX} --event stop`);
  next.hooks = existingHooks;
  return next;
}

export function unmergeCursorHooks(
  existing: Record<string, unknown>,
): Record<string, unknown> | null {
  const next: Record<string, unknown> = { ...existing };
  if (
    next.hooks &&
    typeof next.hooks === "object" &&
    !Array.isArray(next.hooks)
  ) {
    const hooksObj = { ...(next.hooks as Record<string, unknown>) };
    for (const event of ["afterFileEdit", "stop"]) {
      if (!Array.isArray(hooksObj[event])) continue;
      const remaining = (hooksObj[event] as unknown[]).filter(
        (e) => !isOneConnectCursorHook(e),
      );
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
  }
  const remainingKeys = Object.keys(next);
  if (remainingKeys.length === 0) return null;
  if (remainingKeys.length === 1 && remainingKeys[0] === "version") return null;
  return next;
}

function hasCursorEventHook(
  hooksObj: Record<string, unknown>,
  event: string,
): boolean {
  const list = hooksObj[event];
  if (!Array.isArray(list)) return false;
  return list.some(
    (e) =>
      isOneConnectCursorHook(e) &&
      (e as CursorHookEntry).command!.includes(`--event ${event}`),
  );
}

export const cursorAdapter: Adapter = {
  id: "cursor",
  displayName: "Cursor",
  detect(projectDir: string): boolean {
    return (
      fs.existsSync(path.join(projectDir, ".cursor")) ||
      fs.existsSync(path.join(projectDir, ".cursorrules"))
    );
  },
  files(_ctx: AdapterContext): FileWrite[] {
    return [
      {
        path: ".cursor/rules/oneconnect.mdc",
        content: CURSOR_RULE_ONECONNECT,
        mode: "replace",
      },
      {
        path: ".cursor/commands/resume-handoff.md",
        content: CURSOR_COMMAND_RESUME_HANDOFF,
        mode: "replace",
      },
      {
        path: ".cursor/hooks.json",
        content: JSON.stringify(mergeCursorHooks({}), null, 2) + "\n",
        mode: "json-merge",
        mergeJson: mergeCursorHooks,
        unmergeJson: unmergeCursorHooks,
      },
    ];
  },
  mcp(_ctx: AdapterContext): FileWrite[] {
    return [makeMcpServersFileWrite(".cursor/mcp.json", "cursor")];
  },
  doctor(projectDir: string): DoctorCheck[] {
    const checks: DoctorCheck[] = [];

    const rulePath = path.join(projectDir, ".cursor", "rules", "oneconnect.mdc");
    const ruleText = fs.existsSync(rulePath)
      ? fs.readFileSync(rulePath, "utf8")
      : "";
    const ruleOk =
      ruleText.includes("alwaysApply: true") &&
      ruleText.includes("--agent cursor");
    checks.push({
      name: "cursor:rule",
      status: ruleOk ? "pass" : "fail",
      detail: ruleOk
        ? ".cursor/rules/oneconnect.mdc present with alwaysApply: true and --agent cursor"
        : ".cursor/rules/oneconnect.mdc is missing or invalid",
      ...(ruleOk ? {} : { fix: 'Run "oneconnect init --tools cursor".' }),
    });

    const cmdPath = path.join(
      projectDir,
      ".cursor",
      "commands",
      "resume-handoff.md",
    );
    const cmdOk =
      fs.existsSync(cmdPath) &&
      fs.readFileSync(cmdPath, "utf8").includes("--agent cursor");
    checks.push({
      name: "cursor:command",
      status: cmdOk ? "pass" : "fail",
      detail: cmdOk
        ? ".cursor/commands/resume-handoff.md present with baked-in --agent cursor"
        : ".cursor/commands/resume-handoff.md is missing or lacks --agent cursor",
      ...(cmdOk ? {} : { fix: 'Run "oneconnect init --tools cursor".' }),
    });

    const hooksPath = path.join(projectDir, ".cursor", "hooks.json");
    if (!fs.existsSync(hooksPath)) {
      checks.push({
        name: "cursor:hooks",
        status: "fail",
        detail: ".cursor/hooks.json is missing",
        fix: 'Run "oneconnect init --tools cursor".',
      });
    } else {
      try {
        const parsed = JSON.parse(fs.readFileSync(hooksPath, "utf8")) as Record<
          string,
          unknown
        >;
        const hooksObj =
          parsed.hooks &&
          typeof parsed.hooks === "object" &&
          !Array.isArray(parsed.hooks)
            ? (parsed.hooks as Record<string, unknown>)
            : {};
        const ok =
          parsed.version === 1 &&
          hasCursorEventHook(hooksObj, "afterFileEdit") &&
          hasCursorEventHook(hooksObj, "stop");
        checks.push({
          name: "cursor:hooks",
          status: ok ? "pass" : "fail",
          detail: ok
            ? ".cursor/hooks.json (version 1) has OneConnect afterFileEdit and stop hooks"
            : ".cursor/hooks.json is missing version: 1 or OneConnect afterFileEdit/stop hooks",
          ...(ok ? {} : { fix: 'Run "oneconnect init --tools cursor".' }),
        });
      } catch {
        checks.push({
          name: "cursor:hooks",
          status: "fail",
          detail: ".cursor/hooks.json contains invalid JSON",
          fix: 'Fix JSON syntax in .cursor/hooks.json and re-run "oneconnect init --tools cursor".',
        });
      }
    }

    if (fs.existsSync(path.join(projectDir, ".cursorrules"))) {
      checks.push({
        name: "cursor:legacy",
        status: "warn",
        detail:
          "Legacy .cursorrules detected alongside .cursor/rules/oneconnect.mdc; Cursor prefers .cursor/rules/*.mdc",
      });
    }

    return checks;
  },
  setupNotice(_ctx: AdapterContext, options: { mcp: boolean }): SetupNotice {
    return {
      status: "ready",
      message: `Good to go — rule, command & hooks configured${options.mcp ? " (MCP configured)" : ""}, no extra setup required. Reload Cursor if already open.`,
    };
  },
  status: "full",
  notes:
    "Writes .cursor/rules/oneconnect.mdc, .cursor/commands/resume-handoff.md, and .cursor/hooks.json (afterFileEdit, stop) with --agent cursor.",
};
