import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import {
  detectEol,
  hasIntactMarkers,
  removeMarkerBlock,
  upsertMarkerBlock,
} from "../adapters/markers.js";
import {
  ALL_ADAPTERS,
  resolveDoctorAdapters,
  resolveInitAdapters,
} from "../adapters/registry.js";
import type { DoctorCheck, FileWrite } from "../adapters/types.js";
import {
  buildBriefing,
  findUnmatchedIntents,
  listAgents,
} from "../core/briefing.js";
import { collectGitState, findProjectRoot } from "../core/git.js";
import { handleHookEvent } from "../core/hooks.js";
import {
  requireAgentIdentity,
  resolveAgentIdentity,
} from "../core/identity.js";
import { buildSalvage } from "../core/salvage.js";
import {
  appendCheckpoint,
  ensureInitialized,
  initStorage,
  isProjectInitialized,
  isValidAgentId,
  isValidCheckpointType,
  listAgentIds,
  oneConnectDir,
  readAgentLogs,
  readConfig,
  readGroups,
  readManifest,
  removeGroup,
  setGroup,
  writeManifest,
} from "../core/storage.js";
import { runWatchSnapshot } from "../core/watch.js";
import { startMcpStdioServer } from "../mcp/server.js";
import { CLI_BIN, PACKAGE_NAME, PACKAGE_VERSION } from "../meta.js";
import {
  CHECKPOINT_TYPES,
  OneConnectError,
  type CheckpointType,
  type ResumeScope,
} from "../types.js";

export interface CommandIo {
  stdout: (msg: string) => void;
  stderr: (msg: string) => void;
  prompt?: (question: string) => Promise<string>;
  isInteractive?: boolean;
}

const defaultIo: CommandIo = {
  stdout: (msg) => process.stdout.write(`${msg}\n`),
  stderr: (msg) => process.stderr.write(`${msg}\n`),
  isInteractive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  prompt: async (question: string) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      return await rl.question(question);
    } finally {
      rl.close();
    }
  },
};

function resolveProject(projectFlag?: string): string {
  const start = projectFlag ? path.resolve(projectFlag) : process.cwd();
  return findProjectRoot(start);
}

function splitCommaList(value?: string): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Splits --files on commas, and also handles agents that pass space-separated
 * file paths inside quotes (e.g. "src/a.js src/b.js") without breaking real
 * filenames containing spaces (e.g. "docs/my notes.md").
 */
function parseFilesArg(value: string | undefined, projectDir: string): string[] {
  const chunks = splitCommaList(value);
  const result: string[] = [];
  for (const chunk of chunks) {
    if (/\s/.test(chunk) && !fs.existsSync(path.resolve(projectDir, chunk))) {
      const tokens = chunk.split(/\s+/).filter(Boolean);
      const allLookLikePaths =
        tokens.length > 1 &&
        tokens.every(
          (tok) =>
            /\.[a-z0-9]{1,10}$/i.test(tok) ||
            fs.existsSync(path.resolve(projectDir, tok)),
        );
      if (allLookLikePaths) {
        result.push(...tokens);
        continue;
      }
    }
    result.push(chunk);
  }
  return result;
}

function detectJsonFormatting(raw: string): {
  indent: string;
  trailing: string;
  eol: "\r\n" | "\n";
} {
  const eol = detectEol(raw);
  const trailingMatch = raw.match(/(?:\r\n|\n)+$/);
  const trailing = trailingMatch ? trailingMatch[0] : "";
  if (!raw.includes("\n")) {
    return { indent: "", trailing, eol };
  }
  const indentMatch = raw.match(/\r?\n([ \t]+)"/);
  const indent = indentMatch ? indentMatch[1] : "  ";
  return { indent, trailing: trailing || eol, eol };
}

function serializeJsonWithFormatting(
  obj: Record<string, unknown>,
  fmt: { indent: string; trailing: string; eol?: "\r\n" | "\n" },
): string {
  const raw =
    fmt.indent === ""
      ? JSON.stringify(obj)
      : JSON.stringify(obj, null, fmt.indent);
  const eol = fmt.eol ?? (fmt.trailing.includes("\r\n") ? "\r\n" : "\n");
  const normalized = eol === "\r\n" ? raw.replace(/\n/g, "\r\n") : raw;
  return `${normalized}${fmt.trailing}`;
}

function pruneEmptyParentDirs(filePath: string, projectDir: string): void {
  const rootAbs = path.resolve(projectDir);
  let dir = path.dirname(path.resolve(filePath));
  while (dir !== rootAbs && dir.startsWith(rootAbs)) {
    if (!fs.existsSync(dir)) break;
    const entries = fs.readdirSync(dir);
    if (entries.length > 0) break;
    fs.rmdirSync(dir);
    dir = path.dirname(dir);
  }
}

export async function runInit(
  options: {
    project?: string;
    yes?: boolean;
    gitignore?: boolean;
    tools?: string;
    mcp?: boolean;
    json?: boolean;
  },
  io: CommandIo = defaultIo,
): Promise<number> {
  const projectDir = resolveProject(options.project);
  const interactive = Boolean(io.isInteractive && !options.yes && !options.json);

  const prevManifest = isProjectInitialized(projectDir)
    ? readManifest(projectDir)
    : {
        createdFiles: [],
        modifiedFiles: [],
        originalTrailing: {},
        originalFormatting: {},
        enabledAdapters: [],
        mcpEnabled: false,
      };

  const useMcp = options.mcp ?? prevManifest.mcpEnabled ?? false;
  const adapters = resolveInitAdapters(
    projectDir,
    options.tools,
    prevManifest.enabledAdapters,
  );
  const previewConfig = readConfig(projectDir);
  const plannedFiles = Array.from(
    new Set([
      ...adapters.flatMap((a) => [
        ...a.files({ projectDir, config: previewConfig }).map((f) => f.path),
        ...(useMcp && a.mcp
          ? a.mcp({ projectDir, config: previewConfig }).map((f) => f.path)
          : []),
      ]),
      ".oneconnect/config.json",
    ]),
  );

  if (interactive && io.prompt) {
    io.stdout(`OneConnect init in: ${projectDir}`);
    io.stdout(
      `Adapters: ${adapters.map((a) => a.displayName).join(", ")}`,
    );
    io.stdout(`Planned writes: ${plannedFiles.join(", ")}`);
    const confirm = (await io.prompt("Proceed? (Y/n) ")).trim().toLowerCase();
    if (confirm === "n" || confirm === "no") {
      io.stdout("Aborted.");
      return 0;
    }
  }

  let shouldGitignore = options.gitignore;
  if (shouldGitignore === undefined) {
    if (interactive && io.prompt) {
      const ans = (
        await io.prompt("Gitignore .oneconnect/ (private, recommended)? (Y/n) ")
      )
        .trim()
        .toLowerCase();
      shouldGitignore = ans !== "n" && ans !== "no";
    } else {
      shouldGitignore = true;
    }
  }

  const config = initStorage(projectDir, { gitignore: shouldGitignore });
  const manifest = readManifest(projectDir);
  const createdSet = new Set(manifest.createdFiles);
  const modifiedSet = new Set(manifest.modifiedFiles);
  const enabledSet = new Set(manifest.enabledAdapters);
  const writtenFiles: string[] = [];

  for (const adapter of adapters) {
    enabledSet.add(adapter.id);
    const writes = [
      ...adapter.files({ projectDir, config }),
      ...(useMcp && adapter.mcp ? adapter.mcp({ projectDir, config }) : []),
    ];
    for (const fw of writes) {
      const absPath = path.join(projectDir, fw.path);
      const existed = fs.existsSync(absPath);
      const existing = existed ? fs.readFileSync(absPath, "utf8") : null;

      if (fw.mode === "markers") {
        const res = upsertMarkerBlock(
          existing,
          fw.content,
          fw.markerStyle ?? "html",
        );
        if (res.changed) {
          fs.mkdirSync(path.dirname(absPath), { recursive: true });
          fs.writeFileSync(absPath, res.content, "utf8");
        }
        if (res.created) {
          createdSet.add(fw.path);
        } else {
          modifiedSet.add(fw.path);
          if (
            res.originalTrailing !== null &&
            !(fw.path in manifest.originalTrailing)
          ) {
            manifest.originalTrailing[fw.path] = res.originalTrailing;
          }
        }
        writtenFiles.push(fw.path);
      } else if (fw.mode === "replace") {
        if (!existed || existing !== fw.content) {
          fs.mkdirSync(path.dirname(absPath), { recursive: true });
          fs.writeFileSync(absPath, fw.content, "utf8");
        }
        if (!existed) {
          createdSet.add(fw.path);
        } else {
          modifiedSet.add(fw.path);
        }
        writtenFiles.push(fw.path);
      } else if (fw.mode === "create-if-missing") {
        if (!existed) {
          fs.mkdirSync(path.dirname(absPath), { recursive: true });
          fs.writeFileSync(absPath, fw.content, "utf8");
          createdSet.add(fw.path);
          writtenFiles.push(fw.path);
        }
      } else if (fw.mode === "json-merge") {
        if (!existed) {
          fs.mkdirSync(path.dirname(absPath), { recursive: true });
          fs.writeFileSync(absPath, fw.content, "utf8");
          createdSet.add(fw.path);
          writtenFiles.push(fw.path);
        } else {
          let parsed: unknown;
          try {
            parsed = JSON.parse(existing!);
          } catch {
            throw new OneConnectError(
              "INVALID_JSON",
              `Cannot merge OneConnect config into ${fw.path}: existing file is not valid JSON.`,
            );
          }
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new OneConnectError(
              "INVALID_JSON",
              `Cannot merge OneConnect config into ${fw.path}: expected a JSON object.`,
            );
          }
          const fmt = detectJsonFormatting(existing!);
          if (!(fw.path in manifest.originalFormatting)) {
            manifest.originalFormatting[fw.path] = {
              indent: fmt.indent,
              trailing: fmt.trailing,
            };
          }
          const merged = fw.mergeJson
            ? fw.mergeJson(parsed as Record<string, unknown>)
            : (parsed as Record<string, unknown>);
          const nextText = serializeJsonWithFormatting(merged, fmt);
          if (nextText !== existing) {
            fs.writeFileSync(absPath, nextText, "utf8");
          }
          modifiedSet.add(fw.path);
          writtenFiles.push(fw.path);
        }
      }
    }
  }

  if (shouldGitignore) {
    const gitignorePath = path.join(projectDir, ".gitignore");
    const existed = fs.existsSync(gitignorePath);
    const existing = existed ? fs.readFileSync(gitignorePath, "utf8") : null;
    const res = upsertMarkerBlock(existing, ".oneconnect/", "hash");
    if (res.changed) {
      fs.writeFileSync(gitignorePath, res.content, "utf8");
    }
    if (res.created) {
      createdSet.add(".gitignore");
    } else {
      modifiedSet.add(".gitignore");
      if (
        res.originalTrailing !== null &&
        !(".gitignore" in manifest.originalTrailing)
      ) {
        manifest.originalTrailing[".gitignore"] = res.originalTrailing;
      }
    }
    writtenFiles.push(".gitignore");
  }

  manifest.createdFiles = Array.from(createdSet);
  manifest.modifiedFiles = Array.from(modifiedSet);
  manifest.enabledAdapters = Array.from(enabledSet);
  manifest.mcpEnabled = useMcp;
  writeManifest(projectDir, manifest);

  const uniqueWritten = Array.from(new Set(writtenFiles));
  const setupNotices = adapters.map((a) => {
    const notice = a.setupNotice
      ? a.setupNotice({ projectDir, config }, { mcp: useMcp })
      : {
          status: "ready" as const,
          message: "Good to go — no extra setup required.",
        };
    return {
      adapter: a.id,
      displayName: a.displayName,
      status: notice.status,
      message: notice.message,
    };
  });

  if (options.json) {
    io.stdout(
      JSON.stringify(
        {
          ok: true,
          projectDir,
          config,
          adapters: adapters.map((a) => a.id),
          mcp: useMcp,
          writtenFiles: uniqueWritten,
          gitignore: shouldGitignore,
          setupNotices,
        },
        null,
        2,
      ),
    );
  } else {
    io.stdout(`Initialized OneConnect in ${projectDir}`);
    io.stdout(`Adapters: ${adapters.map((a) => a.id).join(", ")}`);
    io.stdout(`Updated: ${uniqueWritten.join(", ")}`);
    io.stdout(
      `.oneconnect/ is ${shouldGitignore ? "gitignored (private)" : "tracked by git (shared; local.json remains gitignored)"}`,
    );
    io.stdout("");
    io.stdout("Setup status:");
    for (const notice of setupNotices) {
      const tag = notice.status === "ready" ? "[READY]" : "[ACTION]";
      io.stdout(`  ${tag} ${notice.adapter}: ${notice.message}`);
    }
    io.stdout("");
    io.stdout("In any agent, type: resume handoff");
  }
  return 0;
}

export function runCheckpoint(
  options: {
    project?: string;
    agent?: string;
    type?: string;
    text?: string;
    files?: string;
    ref?: string;
    json?: boolean;
  },
  io: CommandIo = defaultIo,
): number {
  const projectDir = resolveProject(options.project);
  const identity = requireAgentIdentity(options.agent);

  if (!options.type) {
    throw new OneConnectError(
      "MISSING_TYPE",
      `Missing --type. Expected one of: ${CHECKPOINT_TYPES.join(", ")}.`,
    );
  }
  if (!isValidCheckpointType(options.type)) {
    throw new OneConnectError(
      "INVALID_TYPE",
      `Invalid --type "${options.type}". Expected one of: ${CHECKPOINT_TYPES.join(", ")}.`,
    );
  }
  if (!options.text) {
    throw new OneConnectError("MISSING_TEXT", "Missing --text.");
  }

  const files = parseFilesArg(options.files, projectDir);
  const result = appendCheckpoint({
    projectDir,
    agent: identity.agent,
    type: options.type as CheckpointType,
    text: options.text,
    files,
    ref: options.ref ?? null,
  });

  if (options.json) {
    io.stdout(JSON.stringify({ ok: true, ...result }, null, 2));
  } else {
    const redactNote =
      result.redactedSecretsCount > 0
        ? ` (redacted ${result.redactedSecretsCount} secret${result.redactedSecretsCount === 1 ? "" : "s"})`
        : "";
    io.stdout(
      `Checkpoint ${result.record.id} recorded for ${result.record.agent} (${result.record.type})${redactNote}`,
    );
  }
  return 0;
}

export function runResume(
  options: {
    project?: string;
    agent?: string;
    list?: boolean;
    from?: string;
    all?: boolean;
    none?: boolean;
    group?: string;
    maxTokens?: string;
    json?: boolean;
  },
  io: CommandIo = defaultIo,
): number {
  const projectDir = resolveProject(options.project);

  if (options.list) {
    const identity = resolveAgentIdentity(options.agent);
    const listed = listAgents(projectDir, identity.agent ?? undefined);
    if (options.json) {
      io.stdout(JSON.stringify({ ok: true, ...listed }, null, 2));
    } else {
      io.stdout(listed.formatted);
    }
    return 0;
  }

  const identity = requireAgentIdentity(options.agent);
  const scopeCount =
    Number(Boolean(options.from)) +
    Number(Boolean(options.all)) +
    Number(Boolean(options.none)) +
    Number(Boolean(options.group));

  if (scopeCount === 0) {
    throw new OneConnectError(
      "MISSING_SCOPE",
      'Specify a scope: --from <a,b>, --group <name>, --all, or --none. Run "oneconnect resume --list" first and ask the user.',
    );
  }
  if (scopeCount > 1) {
    throw new OneConnectError(
      "CONFLICTING_SCOPE",
      "Pass only one of --from, --group, --all, or --none.",
    );
  }

  let scope: ResumeScope;
  if (options.none) {
    scope = { mode: "none" };
  } else if (options.all) {
    scope = { mode: "all" };
  } else if (options.group) {
    scope = { mode: "group", group: options.group, agents: [] };
  } else {
    const fromAgents = splitCommaList(options.from).map((a) => a.toLowerCase());
    if (fromAgents.length === 0) {
      throw new OneConnectError(
        "INVALID_FROM",
        "--from requires at least one agent id (e.g. --from antigravity).",
      );
    }
    for (const a of fromAgents) {
      if (!isValidAgentId(a)) {
        throw new OneConnectError(
          "INVALID_AGENT",
          `Invalid agent id "${a}" in --from.`,
        );
      }
    }
    scope = { mode: "from", agents: fromAgents };
  }

  let maxTokens: number | undefined;
  if (options.maxTokens !== undefined) {
    const parsed = Number.parseInt(options.maxTokens, 10);
    if (Number.isNaN(parsed) || parsed <= 0) {
      throw new OneConnectError(
        "INVALID_MAX_TOKENS",
        `Invalid --max-tokens "${options.maxTokens}". Must be a positive integer.`,
      );
    }
    maxTokens = parsed;
  }

  const briefing = buildBriefing({
    projectDir,
    requestingAgent: identity.agent,
    scope,
    maxTokens,
  });

  if (options.json) {
    io.stdout(JSON.stringify({ ok: true, ...briefing }, null, 2));
  } else {
    io.stdout(briefing.markdown);
  }
  return 0;
}

export function runStatus(
  options: { project?: string; json?: boolean },
  io: CommandIo = defaultIo,
): number {
  const projectDir = resolveProject(options.project);
  ensureInitialized(projectDir);

  const config = readConfig(projectDir);
  const agentIds = listAgentIds(projectDir);
  const groups = readGroups(projectDir);
  const git = collectGitState(projectDir);

  const agents = agentIds.map((agent) => {
    const { records, corruptLines } = readAgentLogs(projectDir, agent);
    const unmatched = findUnmatchedIntents(records);
    const last = records.length > 0 ? records[records.length - 1] : null;
    return {
      agent,
      checkpointCount: records.length,
      interruptedIntents: unmatched,
      lastCheckpoint: last,
      corruptLines,
    };
  });

  if (options.json) {
    io.stdout(
      JSON.stringify(
        {
          ok: true,
          projectDir,
          projectName: config.projectName,
          agents,
          groups,
          git,
        },
        null,
        2,
      ),
    );
    return 0;
  }

  io.stdout(`OneConnect Status: ${config.projectName} (${projectDir})`);
  io.stdout(
    git.isGitRepo
      ? `Git: branch ${git.branch ?? "unknown"}, ${git.changedFiles.length} uncommitted change(s)`
      : "Git: not a git repository",
  );
  const groupEntries = Object.entries(groups);
  if (groupEntries.length > 0) {
    io.stdout(
      `Groups: ${groupEntries.map(([g, m]) => `${g} (${m.join(", ")})`).join(" | ")}`,
    );
  }
  io.stdout("");
  if (agents.length === 0) {
    io.stdout("No agents recorded yet.");
  } else {
    for (const a of agents) {
      const warn =
        a.interruptedIntents.length > 0
          ? ` [! ${a.interruptedIntents.length} interrupted intent(s)]`
          : "";
      const lastStr = a.lastCheckpoint
        ? `last: [${a.lastCheckpoint.type}] ${a.lastCheckpoint.text}`
        : "no checkpoints";
      io.stdout(
        `- ${a.agent} (${a.checkpointCount} checkpoints)${warn}: ${lastStr}`,
      );
    }
  }
  return 0;
}

export function runSalvage(
  options: { project?: string; from?: string; group?: string; json?: boolean },
  io: CommandIo = defaultIo,
): number {
  const projectDir = resolveProject(options.project);
  if (options.from && options.group) {
    throw new OneConnectError(
      "CONFLICTING_SCOPE",
      "Pass either --from or --group, not both.",
    );
  }
  const fromAgents = options.from
    ? splitCommaList(options.from).map((a) => a.toLowerCase())
    : undefined;

  if (fromAgents) {
    for (const a of fromAgents) {
      if (!isValidAgentId(a)) {
        throw new OneConnectError(
          "INVALID_AGENT",
          `Invalid agent id "${a}" in --from.`,
        );
      }
    }
  }

  const salvage = buildSalvage({
    projectDir,
    fromAgents,
    groupName: options.group,
  });
  if (options.json) {
    io.stdout(JSON.stringify({ ok: true, ...salvage }, null, 2));
  } else {
    io.stdout(salvage.markdown);
  }
  return 0;
}

export function runGroup(
  options: {
    project?: string;
    action?: string;
    name?: string;
    members?: string;
    json?: boolean;
  },
  io: CommandIo = defaultIo,
): number {
  const projectDir = resolveProject(options.project);
  const action = (options.action ?? "list").toLowerCase();

  if (action === "list") {
    ensureInitialized(projectDir);
    const groups = readGroups(projectDir);
    if (options.json) {
      io.stdout(JSON.stringify({ ok: true, groups }, null, 2));
    } else {
      const entries = Object.entries(groups);
      if (entries.length === 0) {
        io.stdout("No groups configured.");
      } else {
        for (const [g, members] of entries) {
          io.stdout(`${g}: ${members.join(", ")}`);
        }
      }
    }
    return 0;
  }

  if (action === "set") {
    if (!options.name || !options.members) {
      throw new OneConnectError(
        "INVALID_USAGE",
        "Usage: oneconnect group set <name> <agent1,agent2>",
      );
    }
    const members = splitCommaList(options.members);
    const groups = setGroup(projectDir, options.name, members);
    const key = options.name.trim().toLowerCase();
    if (options.json) {
      io.stdout(
        JSON.stringify({ ok: true, group: key, members: groups[key], groups }, null, 2),
      );
    } else {
      io.stdout(`Group "${key}" set to: ${groups[key].join(", ")}`);
    }
    return 0;
  }

  if (action === "remove" || action === "delete") {
    if (!options.name) {
      throw new OneConnectError(
        "INVALID_USAGE",
        "Usage: oneconnect group remove <name>",
      );
    }
    const res = removeGroup(projectDir, options.name);
    const key = options.name.trim().toLowerCase();
    if (options.json) {
      io.stdout(
        JSON.stringify({ ok: true, removed: res.removed, group: key, groups: res.groups }, null, 2),
      );
    } else {
      io.stdout(
        res.removed ? `Removed group "${key}".` : `Group "${key}" not found.`,
      );
    }
    return 0;
  }

  throw new OneConnectError(
    "UNKNOWN_SUBCOMMAND",
    `Unknown group action "${action}". Expected: set, list, or remove.`,
  );
}

export async function runWatch(
  options: {
    project?: string;
    agent?: string;
    interval?: string;
    once?: boolean;
    json?: boolean;
  },
  io: CommandIo = defaultIo,
): Promise<number> {
  const projectDir = resolveProject(options.project);
  const identity = requireAgentIdentity(options.agent);
  ensureInitialized(projectDir);

  let intervalSec = 300;
  if (options.interval !== undefined) {
    const parsed = Number.parseInt(options.interval, 10);
    if (Number.isNaN(parsed) || parsed <= 0) {
      throw new OneConnectError(
        "INVALID_INTERVAL",
        `Invalid --interval "${options.interval}". Must be a positive integer (seconds).`,
      );
    }
    intervalSec = parsed;
  }

  const first = runWatchSnapshot({ projectDir, agent: identity.agent });
  if (options.once) {
    if (options.json) {
      io.stdout(JSON.stringify({ ok: true, ...first }, null, 2));
    } else {
      io.stdout(
        first.recorded
          ? `Watch snapshot ${first.checkpointId}: ${first.reason}`
          : `Watch: ${first.reason}`,
      );
    }
    return 0;
  }

  if (!options.json) {
    io.stdout(
      `Watching ${projectDir} as "${identity.agent}" every ${intervalSec}s (Ctrl+C to stop)...`,
    );
    if (first.recorded) {
      io.stdout(`Snapshot ${first.checkpointId}: ${first.reason}`);
    }
  } else {
    io.stdout(JSON.stringify({ ok: true, ...first }));
  }

  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      const snap = runWatchSnapshot({ projectDir, agent: identity.agent });
      if (snap.recorded) {
        if (options.json) {
          io.stdout(JSON.stringify({ ok: true, ...snap }));
        } else {
          io.stdout(`Snapshot ${snap.checkpointId}: ${snap.reason}`);
        }
      }
    }, intervalSec * 1000);

    const stop = () => {
      clearInterval(timer);
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      resolve();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });

  return 0;
}

export function runWhoami(
  options: { agent?: string; json?: boolean },
  io: CommandIo = defaultIo,
): number {
  const res = resolveAgentIdentity(options.agent);
  if (options.json) {
    io.stdout(JSON.stringify({ ok: res.agent !== null, ...res }, null, 2));
  } else if (res.agent) {
    io.stdout(`${res.agent} (${res.reason})`);
  } else {
    io.stdout(`unknown (${res.reason})`);
  }
  return res.agent ? 0 : 1;
}

export function runHook(
  options: {
    tool?: string;
    event?: string;
    project?: string;
    stdinText?: string;
    json?: boolean;
  },
  io: CommandIo = defaultIo,
): number {
  if (!options.tool) {
    throw new OneConnectError(
      "MISSING_TOOL",
      "Usage: oneconnect hook <tool> --event <event>",
    );
  }
  const result = handleHookEvent({
    tool: options.tool.toLowerCase(),
    event: options.event,
    project: options.project,
    stdinText: options.stdinText,
  });
  if (options.json) {
    io.stdout(JSON.stringify({ ok: true, ...result }, null, 2));
  } else if (result.stdoutJson) {
    io.stdout(JSON.stringify(result.stdoutJson));
  }
  return 0;
}

export async function runMcp(options: {
  project?: string;
  agent?: string;
}): Promise<number> {
  const projectDir = options.project ? resolveProject(options.project) : undefined;
  await startMcpStdioServer({
    defaultProjectDir: projectDir,
    defaultAgent: options.agent,
  });
  return 0;
}

function checkCliReachable(): { reachable: boolean; detail: string } {
  const cmd = process.platform === "win32" ? "where" : "which";
  try {
    const out = execFileSync(cmd, [CLI_BIN], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    if (out) {
      return {
        reachable: true,
        detail: `Found on PATH: ${out.split(/\r?\n/)[0]}`,
      };
    }
  } catch {
    // Not on PATH
  }
  return {
    reachable: false,
    detail: `${CLI_BIN} binary not found on PATH (global or local install recommended so hooks and checkpoints run fast)`,
  };
}

function getGitVersion(): string {
  try {
    return execFileSync("git", ["--version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    return "unavailable";
  }
}

export function runDoctor(
  options: { project?: string; report?: boolean; json?: boolean },
  io: CommandIo = defaultIo,
): number {
  const projectDir = resolveProject(options.project);
  const checks: DoctorCheck[] = [];

  const initialized = isProjectInitialized(projectDir);
  checks.push({
    name: "storage",
    status: initialized ? "pass" : "fail",
    detail: initialized
      ? `.oneconnect/config.json found in ${projectDir}`
      : `.oneconnect/config.json not found in ${projectDir}`,
    ...(initialized ? {} : { fix: 'Run "oneconnect init" in the project root.' }),
  });

  const agentsMdPath = path.join(projectDir, "AGENTS.md");
  const agentsMdExists = fs.existsSync(agentsMdPath);
  const agentsMdOk =
    agentsMdExists &&
    hasIntactMarkers(fs.readFileSync(agentsMdPath, "utf8"), "html");
  checks.push({
    name: "adapter:agents-md",
    status: agentsMdOk ? "pass" : "fail",
    detail: agentsMdOk
      ? "AGENTS.md exists with intact OneConnect markers"
      : agentsMdExists
        ? "AGENTS.md exists but OneConnect markers are missing or broken"
        : "AGENTS.md does not exist",
    ...(agentsMdOk
      ? {}
      : { fix: 'Run "oneconnect init" to restore AGENTS.md markers.' }),
  });

  const manifest = initialized
    ? readManifest(projectDir)
    : {
        createdFiles: [],
        modifiedFiles: [],
        originalTrailing: {},
        originalFormatting: {},
        enabledAdapters: [],
      };
  const doctorAdapters = resolveDoctorAdapters(
    projectDir,
    manifest.enabledAdapters,
  );
  for (const adapter of doctorAdapters) {
    if (adapter.doctor) {
      checks.push(...adapter.doctor(projectDir));
    }
  }

  const cli = checkCliReachable();
  checks.push({
    name: "cli",
    status: cli.reachable ? "pass" : "warn",
    detail: cli.detail,
    ...(cli.reachable
      ? {}
      : {
          fix: `Install globally ("npm i -g ${PACKAGE_NAME}") or locally ("npm i -D ${PACKAGE_NAME}").`,
        }),
  });

  const whoami = resolveAgentIdentity();
  checks.push({
    name: "identity",
    status: whoami.agent ? "pass" : "warn",
    detail: whoami.agent
      ? `Resolved agent id "${whoami.agent}" (${whoami.reason})`
      : "No ambient agent id in current shell (expected when run by a human; agents use baked-in --agent <id>)",
  });

  const git = collectGitState(projectDir);
  checks.push({
    name: "git",
    status: git.isGitRepo ? "pass" : "warn",
    detail: git.isGitRepo
      ? `Git repo detected (branch: ${git.branch ?? "unknown"})`
      : "Not a git repository (checkpoint/resume still work without git salvage)",
  });

  if (initialized) {
    const groupsPath = path.join(oneConnectDir(projectDir), "groups.json");
    if (fs.existsSync(groupsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(groupsPath, "utf8"));
        const validShape =
          Boolean(parsed) &&
          typeof parsed === "object" &&
          !Array.isArray(parsed) &&
          Object.values(parsed as Record<string, unknown>).every(
            (v) =>
              Array.isArray(v) &&
              v.every((m) => typeof m === "string" && isValidAgentId(m)),
          );
        checks.push({
          name: "groups",
          status: validShape ? "pass" : "fail",
          detail: validShape
            ? ".oneconnect/groups.json is valid"
            : ".oneconnect/groups.json has invalid structure or agent ids",
          ...(validShape
            ? {}
            : { fix: 'Fix .oneconnect/groups.json or recreate groups via "oneconnect group set".' }),
        });
      } catch {
        checks.push({
          name: "groups",
          status: "fail",
          detail: ".oneconnect/groups.json contains invalid JSON",
          fix: "Fix JSON syntax in .oneconnect/groups.json.",
        });
      }
    }

    const localPath = path.join(oneConnectDir(projectDir), "local.json");
    if (fs.existsSync(localPath)) {
      try {
        JSON.parse(fs.readFileSync(localPath, "utf8"));
        checks.push({
          name: "local-state",
          status: "pass",
          detail: ".oneconnect/local.json is valid",
        });
      } catch {
        checks.push({
          name: "local-state",
          status: "warn",
          detail: ".oneconnect/local.json contains invalid JSON (resetting it is safe)",
          fix: "Delete .oneconnect/local.json to reset local suggestions.",
        });
      }
    }

    if (manifest.mcpEnabled) {
      const cfg = readConfig(projectDir);
      for (const adapter of doctorAdapters) {
        if (!adapter.mcp) continue;
        for (const fw of adapter.mcp({ projectDir, config: cfg })) {
          const abs = path.join(projectDir, fw.path);
          const exists = fs.existsSync(abs);
          const content = exists ? fs.readFileSync(abs, "utf8") : "";
          const ok = exists && content.includes("oneconnect");
          checks.push({
            name: `mcp:${adapter.id}`,
            status: ok ? "pass" : "fail",
            detail: ok
              ? `${fw.path} has OneConnect MCP registration`
              : `${fw.path} is missing OneConnect MCP registration`,
            ...(ok
              ? {}
              : { fix: `Run "oneconnect init --mcp --tools ${adapter.id}".` }),
          });
        }
      }
    }
  }

  const hasFail = checks.some((c) => c.status === "fail");

  if (options.json) {
    io.stdout(
      JSON.stringify(
        {
          ok: !hasFail,
          package: `${PACKAGE_NAME}@${PACKAGE_VERSION}`,
          node: process.version,
          platform: `${process.platform} (${process.arch})`,
          gitVersion: getGitVersion(),
          projectDir,
          adapters: doctorAdapters.map((a) => a.id),
          mcpEnabled: Boolean(manifest.mcpEnabled),
          checks,
        },
        null,
        2,
      ),
    );
  } else if (options.report) {
    const lines = [
      "=== OneConnect Doctor Report ===",
      `package: ${PACKAGE_NAME}@${PACKAGE_VERSION}`,
      `node: ${process.version}`,
      `platform: ${process.platform} (${process.arch})`,
      `git: ${getGitVersion()}`,
      `project: ${path.basename(projectDir) || projectDir}`,
      `adapters: ${doctorAdapters.map((a) => a.id).join(", ")}`,
      `mcpEnabled: ${Boolean(manifest.mcpEnabled)}`,
      "checks:",
      ...checks.map((c) => {
        const tag =
          c.status === "pass" ? "PASS" : c.status === "warn" ? "WARN" : "FAIL";
        const fixLine = c.fix ? ` (fix: ${c.fix})` : "";
        return `  [${tag}] ${c.name}: ${c.detail}${fixLine}`;
      }),
      "================================",
    ];
    io.stdout(lines.join("\n"));
  } else {
    io.stdout(`OneConnect Doctor (${projectDir})`);
    for (const c of checks) {
      const tag =
        c.status === "pass" ? "PASS" : c.status === "warn" ? "WARN" : "FAIL";
      io.stdout(`[${tag}] ${c.name}: ${c.detail}`);
      if (c.fix) {
        io.stdout(`       Fix: ${c.fix}`);
      }
    }
  }
  return hasFail ? 1 : 0;
}

export async function runUninstall(
  options: {
    project?: string;
    yes?: boolean;
    deleteData?: boolean;
    keepData?: boolean;
    json?: boolean;
  },
  io: CommandIo = defaultIo,
): Promise<number> {
  const projectDir = resolveProject(options.project);
  const manifest = readManifest(projectDir);
  const hasManifest = fs.existsSync(
    path.join(oneConnectDir(projectDir), "manifest.json"),
  );
  const createdSet = new Set(manifest.createdFiles);
  const modifiedSet = new Set(manifest.modifiedFiles);
  const interactive = Boolean(io.isInteractive && !options.yes && !options.json);

  const removedOrCleaned: string[] = [];
  const config = isProjectInitialized(projectDir)
    ? readConfig(projectDir)
    : readConfig(projectDir);

  const seenPaths = new Set<string>();
  const allFileWritesMap = new Map<string, FileWrite>();
  for (const adapter of ALL_ADAPTERS) {
    const writes = [
      ...adapter.files({ projectDir, config }),
      ...(adapter.mcp ? adapter.mcp({ projectDir, config }) : []),
    ];
    for (const fw of writes) {
      const prev = allFileWritesMap.get(fw.path);
      if (!prev) {
        seenPaths.add(fw.path);
        allFileWritesMap.set(fw.path, fw);
      } else if (
        prev.mode === "json-merge" &&
        fw.mode === "json-merge" &&
        prev.unmergeJson &&
        fw.unmergeJson
      ) {
        const firstUnmerge = prev.unmergeJson;
        const secondUnmerge = fw.unmergeJson;
        allFileWritesMap.set(fw.path, {
          ...prev,
          unmergeJson: (existing) => {
            const step1 = firstUnmerge(existing);
            if (step1 === null) return null;
            return secondUnmerge(step1);
          },
        });
      }
    }
  }
  const allFileWrites = Array.from(allFileWritesMap.values());

  for (const fw of allFileWrites) {
    const absPath = path.join(projectDir, fw.path);
    if (!fs.existsSync(absPath)) continue;

    if (fw.mode === "markers") {
      const content = fs.readFileSync(absPath, "utf8");
      const res = removeMarkerBlock(content, {
        style: fw.markerStyle ?? "html",
        wasCreatedByInit: createdSet.has(fw.path),
        originalTrailing: manifest.originalTrailing[fw.path] ?? null,
      });
      if (res.removed) {
        if (res.content === null) {
          fs.unlinkSync(absPath);
          pruneEmptyParentDirs(absPath, projectDir);
          removedOrCleaned.push(`${fw.path} (deleted)`);
        } else {
          fs.writeFileSync(absPath, res.content, "utf8");
          removedOrCleaned.push(`${fw.path} (cleaned markers)`);
        }
      }
    } else if (fw.mode === "replace" || fw.mode === "create-if-missing") {
      if (createdSet.has(fw.path)) {
        fs.unlinkSync(absPath);
        pruneEmptyParentDirs(absPath, projectDir);
        removedOrCleaned.push(`${fw.path} (deleted)`);
      }
    } else if (fw.mode === "json-merge") {
      if (createdSet.has(fw.path)) {
        fs.unlinkSync(absPath);
        pruneEmptyParentDirs(absPath, projectDir);
        removedOrCleaned.push(`${fw.path} (deleted)`);
      } else if (
        fw.unmergeJson &&
        (!hasManifest || modifiedSet.has(fw.path))
      ) {
        const raw = fs.readFileSync(absPath, "utf8");
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          const unmerged = fw.unmergeJson(parsed);
          if (unmerged === null && !hasManifest) {
            fs.unlinkSync(absPath);
            pruneEmptyParentDirs(absPath, projectDir);
            removedOrCleaned.push(`${fw.path} (deleted)`);
          } else {
            const targetObj = unmerged ?? {};
            const fmt =
              manifest.originalFormatting[fw.path] ?? detectJsonFormatting(raw);
            const nextText = serializeJsonWithFormatting(targetObj, fmt);
            if (nextText !== raw) {
              fs.writeFileSync(absPath, nextText, "utf8");
              removedOrCleaned.push(`${fw.path} (cleaned OneConnect entries)`);
            }
          }
        } catch {
          // Leave invalid user JSON untouched
        }
      }
    }
  }

  // Also clean up any remaining created files not returned by current adapter detection
  for (const rel of manifest.createdFiles) {
    if (seenPaths.has(rel)) continue;
    if (rel === ".gitignore") continue;
    const absPath = path.join(projectDir, rel);
    if (fs.existsSync(absPath)) {
      fs.unlinkSync(absPath);
      pruneEmptyParentDirs(absPath, projectDir);
      removedOrCleaned.push(`${rel} (deleted)`);
    }
  }

  // Remove .gitignore marker block or delete file if created by init
  const gitignorePath = path.join(projectDir, ".gitignore");
  if (fs.existsSync(gitignorePath)) {
    const content = fs.readFileSync(gitignorePath, "utf8");
    const res = removeMarkerBlock(content, {
      style: "hash",
      wasCreatedByInit: createdSet.has(".gitignore"),
      originalTrailing: manifest.originalTrailing[".gitignore"] ?? null,
    });
    if (res.removed) {
      if (res.content === null) {
        fs.unlinkSync(gitignorePath);
        removedOrCleaned.push(".gitignore (deleted)");
      } else {
        fs.writeFileSync(gitignorePath, res.content, "utf8");
        removedOrCleaned.push(".gitignore (cleaned markers)");
      }
    }
  }

  let deleteData = Boolean(options.deleteData);
  if (
    !options.deleteData &&
    !options.keepData &&
    interactive &&
    io.prompt &&
    fs.existsSync(oneConnectDir(projectDir))
  ) {
    const ans = (
      await io.prompt("Delete .oneconnect/ memory data as well? (y/N) ")
    )
      .trim()
      .toLowerCase();
    deleteData = ans === "y" || ans === "yes";
  }

  const ocDir = oneConnectDir(projectDir);
  let dataStatus: "deleted" | "kept" | "absent" = "absent";
  if (fs.existsSync(ocDir)) {
    if (deleteData) {
      fs.rmSync(ocDir, { recursive: true, force: true });
      dataStatus = "deleted";
    } else {
      const manifestPath = path.join(ocDir, "manifest.json");
      if (fs.existsSync(manifestPath)) {
        fs.unlinkSync(manifestPath);
      }
      dataStatus = "kept";
    }
  }

  if (options.json) {
    io.stdout(
      JSON.stringify(
        {
          ok: true,
          projectDir,
          files: removedOrCleaned,
          data: dataStatus,
        },
        null,
        2,
      ),
    );
  } else {
    io.stdout(`Uninstalled OneConnect from ${projectDir}`);
    if (removedOrCleaned.length > 0) {
      io.stdout(`Files updated: ${removedOrCleaned.join(", ")}`);
    }
    io.stdout(`.oneconnect/ data: ${dataStatus}`);
  }
  return 0;
}
