import { OneConnectError } from "../types.js";
import { agentsMdAdapter } from "./agents-md.js";
import { antigravityAdapter } from "./antigravity.js";
import { claudeCodeAdapter } from "./claude-code.js";
import { codexAdapter } from "./codex.js";
import { cursorAdapter } from "./cursor.js";
import { freebuffAdapter } from "./freebuff.js";
import { kiloAdapter } from "./kilo.js";
import { opencodeAdapter } from "./opencode.js";
import type { Adapter } from "./types.js";

export const CORE_ADAPTER: Adapter = agentsMdAdapter;

export const TOOL_ADAPTERS: Adapter[] = [
  claudeCodeAdapter,
  opencodeAdapter,
  codexAdapter,
  kiloAdapter,
  cursorAdapter,
  antigravityAdapter,
  freebuffAdapter,
];

export const ALL_ADAPTERS: Adapter[] = [CORE_ADAPTER, ...TOOL_ADAPTERS];

export function resolveInitAdapters(
  projectDir: string,
  toolsFlag?: string,
  previouslyEnabled: string[] = [],
): Adapter[] {
  const selected = new Map<string, Adapter>();
  selected.set(CORE_ADAPTER.id, CORE_ADAPTER);

  if (toolsFlag !== undefined) {
    const requested = toolsFlag
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (requested.includes("all")) {
      for (const a of TOOL_ADAPTERS) {
        selected.set(a.id, a);
      }
      return Array.from(selected.values());
    }

    for (const id of requested) {
      if (id === CORE_ADAPTER.id) continue;
      const match = TOOL_ADAPTERS.find((a) => a.id === id);
      if (!match) {
        throw new OneConnectError(
          "UNKNOWN_TOOL",
          `Unknown tool adapter "${id}". Available: ${ALL_ADAPTERS.map((a) => a.id).join(", ")}.`,
        );
      }
      selected.set(match.id, match);
    }
    return Array.from(selected.values());
  }

  for (const a of TOOL_ADAPTERS) {
    if (a.detect(projectDir) || previouslyEnabled.includes(a.id)) {
      selected.set(a.id, a);
    }
  }

  return Array.from(selected.values());
}

export function resolveDoctorAdapters(
  projectDir: string,
  enabledAdapters: string[] = [],
): Adapter[] {
  const selected = new Map<string, Adapter>();
  selected.set(CORE_ADAPTER.id, CORE_ADAPTER);
  for (const a of TOOL_ADAPTERS) {
    if (a.detect(projectDir) || enabledAdapters.includes(a.id)) {
      selected.set(a.id, a);
    }
  }
  return Array.from(selected.values());
}
