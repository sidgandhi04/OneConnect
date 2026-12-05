import { CLI_BIN } from "../meta.js";
import type { FileWrite } from "./types.js";

/**
 * Builds a FileWrite for JSON configs using the standard `"mcpServers"` shape
 * (Claude Code `.mcp.json`, Cursor `.cursor/mcp.json`, Antigravity `.agents/mcp_config.json`, Freebuff `.agents/mcp.json`).
 */
export function makeMcpServersFileWrite(
  relPath: string,
  agentId: string,
): FileWrite {
  const entry = {
    command: CLI_BIN,
    args: ["mcp", "--agent", agentId],
  };

  const mergeJson = (existing: Record<string, unknown>) => {
    const next: Record<string, unknown> = { ...existing };
    const servers =
      existing.mcpServers &&
      typeof existing.mcpServers === "object" &&
      !Array.isArray(existing.mcpServers)
        ? { ...(existing.mcpServers as Record<string, unknown>) }
        : {};
    servers.oneconnect = entry;
    next.mcpServers = servers;
    return next;
  };

  const unmergeJson = (existing: Record<string, unknown>) => {
    const next: Record<string, unknown> = { ...existing };
    if (
      next.mcpServers &&
      typeof next.mcpServers === "object" &&
      !Array.isArray(next.mcpServers)
    ) {
      const servers = { ...(next.mcpServers as Record<string, unknown>) };
      delete servers.oneconnect;
      if (Object.keys(servers).length === 0) {
        delete next.mcpServers;
      } else {
        next.mcpServers = servers;
      }
    }
    return Object.keys(next).length === 0 ? null : next;
  };

  return {
    path: relPath,
    content: JSON.stringify(mergeJson({}), null, 2) + "\n",
    mode: "json-merge",
    mergeJson,
    unmergeJson,
  };
}

/**
 * Builds a FileWrite for JSON configs using the `"mcp"` local-command shape
 * (OpenCode `opencode.json` / `.opencode/opencode.json`, Kilo Code `.kilo/kilo.jsonc` / `kilo.jsonc`).
 */
export function makeMcpLocalKeyFileWrite(
  relPath: string,
  agentId: string,
): FileWrite {
  const entry = {
    type: "local",
    command: [CLI_BIN, "mcp", "--agent", agentId],
    enabled: true,
  };

  const mergeJson = (existing: Record<string, unknown>) => {
    const next: Record<string, unknown> = { ...existing };
    const mcp =
      existing.mcp &&
      typeof existing.mcp === "object" &&
      !Array.isArray(existing.mcp)
        ? { ...(existing.mcp as Record<string, unknown>) }
        : {};
    mcp.oneconnect = entry;
    next.mcp = mcp;
    return next;
  };

  const unmergeJson = (existing: Record<string, unknown>) => {
    const next: Record<string, unknown> = { ...existing };
    if (
      next.mcp &&
      typeof next.mcp === "object" &&
      !Array.isArray(next.mcp)
    ) {
      const mcp = { ...(next.mcp as Record<string, unknown>) };
      delete mcp.oneconnect;
      if (Object.keys(mcp).length === 0) {
        delete next.mcp;
      } else {
        next.mcp = mcp;
      }
    }
    return Object.keys(next).length === 0 ? null : next;
  };

  return {
    path: relPath,
    content: JSON.stringify(mergeJson({}), null, 2) + "\n",
    mode: "json-merge",
    mergeJson,
    unmergeJson,
  };
}
