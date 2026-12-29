import { findUnmatchedIntents } from "./briefing.js";
import { findProjectRoot, normalizeRelPath } from "./git.js";
import {
  appendCheckpoint,
  isProjectInitialized,
  readAgentLogs,
} from "./storage.js";

export interface HookPayload {
  cwd?: string;
  hook_event_name?: string;
  hookEventName?: string;
  event?: string;
  tool_name?: string;
  file_path?: string;
  tool_input?: {
    file_path?: string;
    path?: string;
    target_file?: string;
    [key: string]: unknown;
  };
  toolCall?: {
    id?: string;
    name?: string;
    args?: {
      TargetFile?: string;
      Path?: string;
      file_path?: string;
      path?: string;
      [key: string]: unknown;
    };
  };
  [key: string]: unknown;
}

export interface HandleHookInput {
  tool: string;
  event?: string;
  project?: string;
  stdinText?: string;
  env?: Record<string, string | undefined>;
}

export interface HandleHookResult {
  recorded: boolean;
  reason: string;
  checkpointId?: string;
  stdoutJson?: Record<string, unknown>;
}

const AUTO_EDIT_PREFIX = "Hook auto-checkpoint: edited ";

function extractFilePath(
  payload: HookPayload,
  env: Record<string, string | undefined>,
): string | null {
  const candidates = [
    payload.file_path,
    payload.tool_input?.file_path,
    payload.tool_input?.path,
    payload.tool_input?.target_file,
    payload.toolCall?.args?.TargetFile,
    payload.toolCall?.args?.Path,
    payload.toolCall?.args?.file_path,
    payload.toolCall?.args?.path,
    env.CLAUDE_TOOL_INPUT_FILE_PATH,
    env.CLAUDE_FILE_PATH,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) {
      return c.trim();
    }
  }
  return null;
}

function recordEditHook(
  projectDir: string,
  agent: string,
  rawFile: string | null,
  label: string,
): HandleHookResult {
  if (!rawFile) {
    return { recorded: false, reason: `No file_path in ${agent} edit payload` };
  }
  const rel = normalizeRelPath(rawFile, projectDir);
  if (!rel || rel === ".oneconnect" || rel.startsWith(".oneconnect/")) {
    return { recorded: false, reason: "Ignored internal .oneconnect path" };
  }
  const res = appendCheckpoint({
    projectDir,
    agent,
    type: "done",
    ref: null,
    files: [rel],
    text: `${AUTO_EDIT_PREFIX}${rel}${label}`,
  });
  return {
    recorded: true,
    reason: `Recorded edit for ${rel}`,
    checkpointId: res.record.id,
  };
}

function recordStopHook(
  projectDir: string,
  agent: string,
  displayName: string,
): HandleHookResult {
  const { records } = readAgentLogs(projectDir, agent);
  const last = records.length > 0 ? records[records.length - 1] : null;
  if (!last || !last.text.startsWith(AUTO_EDIT_PREFIX)) {
    return {
      recorded: false,
      reason: "No new hook file edits since last Stop/checkpoint",
    };
  }
  const unmatched = findUnmatchedIntents(records);
  const suffix =
    unmatched.length > 0 ? ` (${unmatched.length} open intent(s))` : "";
  const res = appendCheckpoint({
    projectDir,
    agent,
    type: "note",
    text: `${displayName} turn stopped after file edits${suffix}`,
  });
  return {
    recorded: true,
    reason: "Recorded Stop turn summary",
    checkpointId: res.record.id,
  };
}

function recordSessionEndHook(
  projectDir: string,
  agent: string,
  displayName: string,
): HandleHookResult {
  const { records } = readAgentLogs(projectDir, agent);
  if (records.length === 0) {
    return { recorded: false, reason: "No checkpoints in session" };
  }
  const last = records[records.length - 1];
  const prefix = `${displayName} session ended`;
  if (last.type === "handoff" || last.text.startsWith(prefix)) {
    return { recorded: false, reason: "Session end already recorded" };
  }
  const unmatched = findUnmatchedIntents(records);
  const suffix =
    unmatched.length > 0 ? ` with ${unmatched.length} open intent(s)` : "";
  const res = appendCheckpoint({
    projectDir,
    agent,
    type: "note",
    text: `${prefix}${suffix}`,
  });
  return {
    recorded: true,
    reason: "Recorded SessionEnd note",
    checkpointId: res.record.id,
  };
}

export function handleHookEvent(input: HandleHookInput): HandleHookResult {
  let payload: HookPayload = {};
  if (input.stdinText && input.stdinText.trim()) {
    try {
      const parsed = JSON.parse(input.stdinText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed as HookPayload;
      }
    } catch {
      // Ignore malformed stdin JSON so hooks never block the host tool
    }
  }

  const startDir = input.project ?? payload.cwd ?? process.cwd();
  const projectDir = findProjectRoot(startDir);
  const isAntigravity = input.tool === "antigravity";

  if (!isProjectInitialized(projectDir)) {
    return {
      recorded: false,
      reason: "OneConnect not initialized in project",
      ...(isAntigravity ? { stdoutJson: {} } : {}),
    };
  }

  const env = input.env ?? process.env;
  const event =
    input.event ??
    payload.hook_event_name ??
    payload.hookEventName ??
    payload.event ??
    "";

  if (input.tool === "claude-code") {
    if (event === "PostToolUse") {
      const toolLabel = payload.tool_name ? ` (${payload.tool_name})` : "";
      return recordEditHook(
        projectDir,
        "claude-code",
        extractFilePath(payload, env),
        toolLabel,
      );
    }
    if (event === "Stop") {
      return recordStopHook(projectDir, "claude-code", "Claude Code");
    }
    if (event === "SessionEnd") {
      return recordSessionEndHook(projectDir, "claude-code", "Claude Code");
    }
  }

  if (input.tool === "codex") {
    if (event === "PostToolUse") {
      const toolLabel = payload.tool_name ? ` (${payload.tool_name})` : "";
      return recordEditHook(
        projectDir,
        "codex",
        extractFilePath(payload, env),
        toolLabel,
      );
    }
    if (event === "Stop") {
      return recordStopHook(projectDir, "codex", "Codex");
    }
    if (event === "SessionEnd") {
      return recordSessionEndHook(projectDir, "codex", "Codex");
    }
  }

  if (input.tool === "cursor") {
    if (event === "afterFileEdit") {
      return recordEditHook(
        projectDir,
        "cursor",
        extractFilePath(payload, env),
        " (Cursor afterFileEdit)",
      );
    }
    if (event === "stop") {
      return {
        ...recordStopHook(projectDir, "cursor", "Cursor"),
        stdoutJson: {},
      };
    }
  }

  if (input.tool === "antigravity") {
    if (event === "PostToolUse") {
      const toolName = payload.toolCall?.name;
      const toolLabel = toolName ? ` (${toolName})` : "";
      return {
        ...recordEditHook(
          projectDir,
          "antigravity",
          extractFilePath(payload, env),
          toolLabel,
        ),
        stdoutJson: {},
      };
    }
    if (event === "Stop") {
      return {
        ...recordStopHook(projectDir, "antigravity", "Antigravity"),
        stdoutJson: {},
      };
    }
  }

  if (input.tool === "opencode") {
    if (event === "PostToolUse" || event === "tool.execute.after") {
      const toolLabel = payload.tool_name ? ` (${payload.tool_name})` : "";
      return recordEditHook(
        projectDir,
        "opencode",
        extractFilePath(payload, env),
        toolLabel,
      );
    }
    if (event === "Stop" || event === "session.idle") {
      return recordStopHook(projectDir, "opencode", "OpenCode");
    }
  }

  if (input.tool === "kilo") {
    if (event === "PostToolUse" || event === "tool.execute.after") {
      const toolLabel = payload.tool_name ? ` (${payload.tool_name})` : "";
      return recordEditHook(
        projectDir,
        "kilo",
        extractFilePath(payload, env),
        toolLabel,
      );
    }
    if (event === "Stop" || event === "session.idle") {
      return recordStopHook(projectDir, "kilo", "Kilo Code");
    }
  }

  return {
    recorded: false,
    reason: `Unsupported hook tool/event: ${input.tool}/${event}`,
    ...(isAntigravity ? { stdoutJson: {} } : {}),
  };
}
