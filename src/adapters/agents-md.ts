import fs from "node:fs";
import path from "node:path";
import { AGENTS_MD_SNIPPET } from "./templates/agents-md.js";
import type { Adapter, AdapterContext, FileWrite } from "./types.js";

export const agentsMdAdapter: Adapter = {
  id: "agents-md",
  displayName: "AGENTS.md (Universal)",
  detect(projectDir: string): boolean {
    return fs.existsSync(path.join(projectDir, "AGENTS.md"));
  },
  files(_ctx: AdapterContext): FileWrite[] {
    return [
      {
        path: "AGENTS.md",
        content: AGENTS_MD_SNIPPET,
        mode: "markers",
        markerStyle: "html",
      },
    ];
  },
  status: "full",
  notes:
    "Universal adapter for Codex, OpenCode, Kilo Code, Cursor, Antigravity, Gemini CLI, and Claude Code (fallback when CLAUDE.md is absent).",
};
