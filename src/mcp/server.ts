import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod";
import { buildBriefing, listAgents } from "../core/briefing.js";
import { findProjectRoot } from "../core/git.js";
import { requireAgentIdentity, resolveAgentIdentity } from "../core/identity.js";
import { buildSalvage } from "../core/salvage.js";
import {
  appendCheckpoint,
  isValidAgentId,
  setGroup,
} from "../core/storage.js";
import { PACKAGE_NAME, PACKAGE_VERSION } from "../meta.js";
import { CHECKPOINT_TYPES, OneConnectError, type ResumeScope } from "../types.js";

export interface CreateMcpServerOptions {
  defaultProjectDir?: string;
  defaultAgent?: string;
}

function resolveToolProjectDir(
  projectArg: string | undefined,
  defaultProjectDir?: string,
): string {
  const start = projectArg
    ? path.resolve(projectArg)
    : defaultProjectDir
      ? path.resolve(defaultProjectDir)
      : process.cwd();
  return findProjectRoot(start);
}

function toolError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

export function createOneConnectMcpServer(
  options: CreateMcpServerOptions = {},
): McpServer {
  const server = new McpServer({
    name: PACKAGE_NAME,
    version: PACKAGE_VERSION,
  });

  const defaultAgent = options.defaultAgent?.trim().toLowerCase();
  if (defaultAgent && !isValidAgentId(defaultAgent)) {
    throw new OneConnectError(
      "INVALID_AGENT",
      `Invalid default MCP --agent "${options.defaultAgent}".`,
    );
  }

  server.registerTool(
    "oc_list_agents",
    {
      description:
        "List agents that have recorded OneConnect memory in this project, along with last active times, summaries, interrupted-work flags, and groups.",
      inputSchema: {
        agent: z
          .string()
          .optional()
          .describe("Calling agent id (optional if configured at server launch)."),
        project: z
          .string()
          .optional()
          .describe("Optional project directory override."),
      },
    },
    async ({ agent, project }) => {
      try {
        const projectDir = resolveToolProjectDir(
          project,
          options.defaultProjectDir,
        );
        const identity = resolveAgentIdentity(agent ?? defaultAgent);
        const listed = listAgents(projectDir, identity.agent ?? undefined);
        return {
          content: [{ type: "text", text: listed.formatted }],
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "oc_checkpoint",
    {
      description:
        "Record an agent-scoped OneConnect checkpoint (goal, intent, done, decision, note, next, or handoff).",
      inputSchema: {
        agent: z
          .string()
          .optional()
          .describe("Agent id (required unless set via server launch --agent)."),
        type: z
          .enum(CHECKPOINT_TYPES)
          .describe("Checkpoint type."),
        text: z.string().min(1).describe("Checkpoint summary text."),
        files: z
          .array(z.string())
          .optional()
          .describe("Project-relative file paths for intent/done checkpoints."),
        ref: z
          .string()
          .optional()
          .describe("Intent checkpoint id to close when type is 'done'."),
        project: z
          .string()
          .optional()
          .describe("Optional project directory override."),
      },
    },
    async ({ agent, type, text, files, ref, project }) => {
      try {
        const projectDir = resolveToolProjectDir(
          project,
          options.defaultProjectDir,
        );
        const identity = requireAgentIdentity(agent ?? defaultAgent);
        const result = appendCheckpoint({
          projectDir,
          agent: identity.agent,
          type,
          text,
          files,
          ref: ref ?? null,
        });
        const redactNote =
          result.redactedSecretsCount > 0
            ? ` (redacted ${result.redactedSecretsCount} secret(s))`
            : "";
        return {
          content: [
            {
              type: "text",
              text: `Checkpoint ${result.record.id} recorded for ${result.record.agent} (${result.record.type})${redactNote}`,
            },
          ],
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "oc_resume",
    {
      description:
        "Load a scoped OneConnect handoff briefing. Must specify exactly one of: from, all, none, or group.",
      inputSchema: {
        agent: z
          .string()
          .optional()
          .describe("Requesting agent id (required unless set via server launch --agent)."),
        from: z
          .array(z.string())
          .optional()
          .describe("Load memory only from these agent ids."),
        all: z
          .boolean()
          .optional()
          .describe("Load memory from all agents in the project."),
        none: z
          .boolean()
          .optional()
          .describe("Start fresh with no agent memory or git diff loaded."),
        group: z
          .string()
          .optional()
          .describe("Load memory from a named group."),
        maxTokens: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Optional token budget override for the briefing."),
        project: z
          .string()
          .optional()
          .describe("Optional project directory override."),
      },
    },
    async ({ agent, from, all, none, group, maxTokens, project }) => {
      try {
        const projectDir = resolveToolProjectDir(
          project,
          options.defaultProjectDir,
        );
        const identity = requireAgentIdentity(agent ?? defaultAgent);

        const hasFrom = Boolean(from && from.length > 0);
        const scopeCount =
          Number(hasFrom) +
          Number(Boolean(all)) +
          Number(Boolean(none)) +
          Number(Boolean(group));

        if (scopeCount === 0) {
          throw new OneConnectError(
            "MISSING_SCOPE",
            "Specify exactly one of from, all, none, or group. Call oc_list_agents first and ask the user.",
          );
        }
        if (scopeCount > 1) {
          throw new OneConnectError(
            "CONFLICTING_SCOPE",
            "Specify only one of from, all, none, or group.",
          );
        }

        let scope: ResumeScope;
        if (none) {
          scope = { mode: "none" };
        } else if (all) {
          scope = { mode: "all" };
        } else if (group) {
          scope = { mode: "group", group: group.trim().toLowerCase(), agents: [] };
        } else {
          const normalized = from!.map((a) => a.trim().toLowerCase()).filter(Boolean);
          for (const a of normalized) {
            if (!isValidAgentId(a)) {
              throw new OneConnectError(
                "INVALID_AGENT",
                `Invalid agent id "${a}" in from.`,
              );
            }
          }
          scope = { mode: "from", agents: normalized };
        }

        const briefing = buildBriefing({
          projectDir,
          requestingAgent: identity.agent,
          scope,
          maxTokens,
        });
        return {
          content: [{ type: "text", text: briefing.markdown }],
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "oc_salvage",
    {
      description:
        "Show unfinished intents and matching uncommitted workspace changes (optionally scoped by from or group).",
      inputSchema: {
        from: z
          .array(z.string())
          .optional()
          .describe("Optional agent ids to scope salvage output."),
        group: z
          .string()
          .optional()
          .describe("Optional group name to scope salvage output."),
        project: z
          .string()
          .optional()
          .describe("Optional project directory override."),
      },
    },
    async ({ from, group, project }) => {
      try {
        const projectDir = resolveToolProjectDir(
          project,
          options.defaultProjectDir,
        );
        if (from && from.length > 0 && group) {
          throw new OneConnectError(
            "CONFLICTING_SCOPE",
            "Specify either from or group, not both.",
          );
        }
        const normalized = from
          ? from.map((a) => a.trim().toLowerCase()).filter(Boolean)
          : undefined;
        if (normalized) {
          for (const a of normalized) {
            if (!isValidAgentId(a)) {
              throw new OneConnectError(
                "INVALID_AGENT",
                `Invalid agent id "${a}" in from.`,
              );
            }
          }
        }
        const salvage = buildSalvage({
          projectDir,
          fromAgents: normalized,
          groupName: group,
        });
        return {
          content: [{ type: "text", text: salvage.markdown }],
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "oc_set_group",
    {
      description: "Create or update a named group of agent ids in .oneconnect/groups.json.",
      inputSchema: {
        name: z.string().min(1).describe("Group slug (e.g. 'team-a')."),
        agents: z
          .array(z.string())
          .min(1)
          .describe("Agent ids belonging to this group."),
        project: z
          .string()
          .optional()
          .describe("Optional project directory override."),
      },
    },
    async ({ name, agents, project }) => {
      try {
        const projectDir = resolveToolProjectDir(
          project,
          options.defaultProjectDir,
        );
        const groups = setGroup(projectDir, name, agents);
        const key = name.trim().toLowerCase();
        return {
          content: [
            {
              type: "text",
              text: `Group "${key}" set to: ${groups[key].join(", ")}`,
            },
          ],
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  return server;
}

export async function startMcpStdioServer(
  options: CreateMcpServerOptions = {},
): Promise<McpServer> {
  const server = createOneConnectMcpServer(options);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}
