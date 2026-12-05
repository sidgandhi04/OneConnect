import { KNOWN_AGENTS, OneConnectError } from "../types.js";
import { isValidAgentId } from "./storage.js";

export interface IdentityResolution {
  agent: string | null;
  source: "flag" | "env:ONECONNECT_AGENT" | "env:hint" | "unknown";
  reason: string;
}

/**
 * Resolves the calling agent's identity in priority order:
 * 1. Explicit --agent flag (primary, baked into tool-specific rules/commands)
 * 2. ONECONNECT_AGENT environment variable
 * 3. Best-effort environment variable hints (Claude Code verified; others unverified hints)
 */
export function resolveAgentIdentity(
  explicitAgent?: string,
  env: Record<string, string | undefined> = process.env,
): IdentityResolution {
  if (explicitAgent !== undefined) {
    const normalized = explicitAgent.trim().toLowerCase();
    if (!isValidAgentId(normalized)) {
      throw new OneConnectError(
        "INVALID_AGENT",
        `Invalid agent id "${explicitAgent}". Known agents: ${KNOWN_AGENTS.join(", ")}.`,
      );
    }
    return {
      agent: normalized,
      source: "flag",
      reason: `Explicit --agent flag (${normalized})`,
    };
  }

  const override = env.ONECONNECT_AGENT?.trim().toLowerCase();
  if (override) {
    if (!isValidAgentId(override)) {
      throw new OneConnectError(
        "INVALID_AGENT",
        `Invalid ONECONNECT_AGENT "${env.ONECONNECT_AGENT}". Known agents: ${KNOWN_AGENTS.join(", ")}.`,
      );
    }
    return {
      agent: override,
      source: "env:ONECONNECT_AGENT",
      reason: `ONECONNECT_AGENT=${override}`,
    };
  }

  // Verified in Claude Code docs: CLAUDECODE=1 / CLAUDE_CODE_ENTRYPOINT
  if (env.CLAUDECODE === "1" || Boolean(env.CLAUDE_CODE_ENTRYPOINT)) {
    return {
      agent: "claude-code",
      source: "env:hint",
      reason: env.CLAUDE_CODE_ENTRYPOINT
        ? `Hint: CLAUDE_CODE_ENTRYPOINT=${env.CLAUDE_CODE_ENTRYPOINT}`
        : "Hint: CLAUDECODE=1",
    };
  }

  // Unverified hints (observed in runtime/community tooling; baked-in --agent is primary)
  if (
    Boolean(env.CODEX_SANDBOX) ||
    Boolean(env.CODEX_THREAD_ID) ||
    env.CODEX_CI === "1"
  ) {
    return {
      agent: "codex",
      source: "env:hint",
      reason: env.CODEX_THREAD_ID
        ? "Hint: CODEX_THREAD_ID"
        : env.CODEX_SANDBOX
          ? `Hint: CODEX_SANDBOX=${env.CODEX_SANDBOX}`
          : "Hint: CODEX_CI=1",
    };
  }

  if (Boolean(env.OPENCODE_CLIENT)) {
    return {
      agent: "opencode",
      source: "env:hint",
      reason: `Hint: OPENCODE_CLIENT=${env.OPENCODE_CLIENT}`,
    };
  }

  if (env.CURSOR_AGENT === "1" || Boolean(env.CURSOR_TRACE_ID)) {
    return {
      agent: "cursor",
      source: "env:hint",
      reason: env.CURSOR_AGENT ? "Hint: CURSOR_AGENT=1" : "Hint: CURSOR_TRACE_ID",
    };
  }

  return {
    agent: null,
    source: "unknown",
    reason:
      "No --agent flag, ONECONNECT_AGENT override, or agent hint variable found.",
  };
}

/**
 * Resolves agent identity or throws a clear error so OneConnect never writes under a blank or wrong id.
 */
export function requireAgentIdentity(
  explicitAgent?: string,
  env: Record<string, string | undefined> = process.env,
): IdentityResolution & { agent: string } {
  const res = resolveAgentIdentity(explicitAgent, env);
  if (!res.agent) {
    throw new OneConnectError(
      "UNKNOWN_AGENT",
      `Could not determine your agent id (${res.reason}). Pass --agent <id> (known: ${KNOWN_AGENTS.join(", ")}) or set ONECONNECT_AGENT.`,
    );
  }
  return { ...res, agent: res.agent };
}
