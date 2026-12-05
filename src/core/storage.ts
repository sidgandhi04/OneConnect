import fs from "node:fs";
import path from "node:path";
import {
  CHECKPOINT_TYPES,
  OneConnectError,
  type CheckpointRecord,
  type CheckpointType,
  type GroupsMap,
  type LocalState,
  type ProjectConfig,
} from "../types.js";
import { normalizeRelPath } from "./git.js";
import { generateId } from "./id.js";
import { redactSecrets } from "./redact.js";

export const ONECONNECT_DIR = ".oneconnect";
export const CONFIG_FILE = "config.json";
export const GROUPS_FILE = "groups.json";
export const LOCAL_FILE = "local.json";
export const MANIFEST_FILE = "manifest.json";
export const AGENTS_DIR = "agents";
export const LOG_FILE = "log.jsonl";

const AGENT_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;

export interface InstallManifest {
  createdFiles: string[];
  modifiedFiles: string[];
  originalTrailing: Record<string, string>;
  originalFormatting: Record<string, { indent: string; trailing: string }>;
  enabledAdapters: string[];
  mcpEnabled?: boolean;
}

export function isValidAgentId(id: string): boolean {
  return AGENT_SLUG_RE.test(id) && id !== "all" && id !== "none";
}

export function isValidCheckpointType(value: string): value is CheckpointType {
  return (CHECKPOINT_TYPES as readonly string[]).includes(value);
}

export function oneConnectDir(projectDir: string): string {
  return path.join(projectDir, ONECONNECT_DIR);
}

export function isProjectInitialized(projectDir: string): boolean {
  return fs.existsSync(path.join(oneConnectDir(projectDir), CONFIG_FILE));
}

export function ensureInitialized(projectDir: string): void {
  if (!isProjectInitialized(projectDir)) {
    throw new OneConnectError(
      "NOT_INITIALIZED",
      `OneConnect is not initialized in ${projectDir}. Run "oneconnect init" first.`,
    );
  }
}

export function defaultConfig(projectDir: string, gitignore = true): ProjectConfig {
  return {
    schemaVersion: 1,
    projectName: path.basename(path.resolve(projectDir)) || "project",
    triggerPhrases: ["resume handoff"],
    tokenBudget: 2000,
    gitignore,
  };
}

export function initStorage(
  projectDir: string,
  options: { gitignore?: boolean } = {},
): ProjectConfig {
  const dir = oneConnectDir(projectDir);
  fs.mkdirSync(path.join(dir, AGENTS_DIR), { recursive: true });

  const configPath = path.join(dir, CONFIG_FILE);
  let config: ProjectConfig;
  if (fs.existsSync(configPath)) {
    config = readConfig(projectDir);
    if (typeof options.gitignore === "boolean") {
      config.gitignore = options.gitignore;
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
    }
  } else {
    config = defaultConfig(projectDir, options.gitignore ?? true);
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  }

  const groupsPath = path.join(dir, GROUPS_FILE);
  if (!fs.existsSync(groupsPath)) {
    fs.writeFileSync(groupsPath, "{}\n", "utf8");
  }

  const localPath = path.join(dir, LOCAL_FILE);
  if (!fs.existsSync(localPath)) {
    const local: LocalState = { lastSelection: {} };
    fs.writeFileSync(localPath, JSON.stringify(local, null, 2) + "\n", "utf8");
  }

  // Always keep local.json gitignored even if .oneconnect/ itself is committed
  const innerGitignorePath = path.join(dir, ".gitignore");
  if (!fs.existsSync(innerGitignorePath)) {
    fs.writeFileSync(innerGitignorePath, "local.json\n", "utf8");
  }

  return config;
}

export function readConfig(projectDir: string): ProjectConfig {
  const configPath = path.join(oneConnectDir(projectDir), CONFIG_FILE);
  if (!fs.existsSync(configPath)) {
    return defaultConfig(projectDir);
  }
  const raw = JSON.parse(fs.readFileSync(configPath, "utf8")) as Partial<ProjectConfig>;
  return {
    schemaVersion: 1,
    projectName: raw.projectName || path.basename(path.resolve(projectDir)) || "project",
    triggerPhrases: Array.isArray(raw.triggerPhrases)
      ? raw.triggerPhrases
      : ["resume handoff"],
    tokenBudget:
      typeof raw.tokenBudget === "number" && raw.tokenBudget > 0
        ? raw.tokenBudget
        : 2000,
    gitignore: typeof raw.gitignore === "boolean" ? raw.gitignore : true,
  };
}

export function readGroups(projectDir: string): GroupsMap {
  const groupsPath = path.join(oneConnectDir(projectDir), GROUPS_FILE);
  if (!fs.existsSync(groupsPath)) {
    return {};
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(groupsPath, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as GroupsMap;
    }
    return {};
  } catch {
    return {};
  }
}

export function isValidGroupName(name: string): boolean {
  return AGENT_SLUG_RE.test(name) && name !== "all" && name !== "none";
}

export function writeGroups(projectDir: string, groups: GroupsMap): void {
  ensureInitialized(projectDir);
  const groupsPath = path.join(oneConnectDir(projectDir), GROUPS_FILE);
  fs.writeFileSync(groupsPath, JSON.stringify(groups, null, 2) + "\n", "utf8");
}

export function setGroup(
  projectDir: string,
  rawName: string,
  rawAgents: string[],
): GroupsMap {
  ensureInitialized(projectDir);
  const name = rawName.trim().toLowerCase();
  if (!isValidGroupName(name)) {
    throw new OneConnectError(
      "INVALID_GROUP",
      `Invalid group name "${rawName}". Use lowercase alphanumeric slugs (a-z, 0-9, -, _), not "all" or "none".`,
    );
  }
  const agents = Array.from(
    new Set(rawAgents.map((a) => a.trim().toLowerCase()).filter(Boolean)),
  );
  if (agents.length === 0) {
    throw new OneConnectError(
      "EMPTY_GROUP",
      "A group must contain at least one agent id.",
    );
  }
  for (const agent of agents) {
    if (!isValidAgentId(agent)) {
      throw new OneConnectError(
        "INVALID_AGENT",
        `Invalid agent id "${agent}" in group "${name}".`,
      );
    }
  }
  const groups = readGroups(projectDir);
  groups[name] = agents;
  writeGroups(projectDir, groups);
  return groups;
}

export function removeGroup(
  projectDir: string,
  rawName: string,
): { removed: boolean; groups: GroupsMap } {
  ensureInitialized(projectDir);
  const name = rawName.trim().toLowerCase();
  const groups = readGroups(projectDir);
  if (!(name in groups)) {
    return { removed: false, groups };
  }
  delete groups[name];
  writeGroups(projectDir, groups);
  return { removed: true, groups };
}

export function readLocalState(projectDir: string): LocalState {
  const localPath = path.join(oneConnectDir(projectDir), LOCAL_FILE);
  if (!fs.existsSync(localPath)) {
    return { lastSelection: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(localPath, "utf8")) as Partial<LocalState>;
    return {
      lastSelection:
        parsed.lastSelection && typeof parsed.lastSelection === "object"
          ? parsed.lastSelection
          : {},
      ...(parsed.lastWatchSnapshot && typeof parsed.lastWatchSnapshot === "object"
        ? { lastWatchSnapshot: parsed.lastWatchSnapshot }
        : {}),
    };
  } catch {
    return { lastSelection: {} };
  }
}

export function writeLocalState(projectDir: string, state: LocalState): void {
  const localPath = path.join(oneConnectDir(projectDir), LOCAL_FILE);
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, JSON.stringify(state, null, 2) + "\n", "utf8");
}

export function readManifest(projectDir: string): InstallManifest {
  const manifestPath = path.join(oneConnectDir(projectDir), MANIFEST_FILE);
  if (!fs.existsSync(manifestPath)) {
    return {
      createdFiles: [],
      modifiedFiles: [],
      originalTrailing: {},
      originalFormatting: {},
      enabledAdapters: [],
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Partial<InstallManifest>;
    return {
      createdFiles: Array.isArray(parsed.createdFiles) ? parsed.createdFiles : [],
      modifiedFiles: Array.isArray(parsed.modifiedFiles) ? parsed.modifiedFiles : [],
      originalTrailing:
        parsed.originalTrailing && typeof parsed.originalTrailing === "object"
          ? parsed.originalTrailing
          : {},
      originalFormatting:
        parsed.originalFormatting && typeof parsed.originalFormatting === "object"
          ? parsed.originalFormatting
          : {},
      enabledAdapters: Array.isArray(parsed.enabledAdapters)
        ? parsed.enabledAdapters
        : [],
      mcpEnabled: Boolean(parsed.mcpEnabled),
    };
  } catch {
    return {
      createdFiles: [],
      modifiedFiles: [],
      originalTrailing: {},
      originalFormatting: {},
      enabledAdapters: [],
    };
  }
}

export function writeManifest(projectDir: string, manifest: InstallManifest): void {
  const manifestPath = path.join(oneConnectDir(projectDir), MANIFEST_FILE);
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
}

export function agentLogPath(projectDir: string, agent: string): string {
  return path.join(oneConnectDir(projectDir), AGENTS_DIR, agent, LOG_FILE);
}

export function registerAgent(projectDir: string, agent: string): void {
  ensureInitialized(projectDir);
  if (!isValidAgentId(agent)) {
    throw new OneConnectError(
      "INVALID_AGENT",
      `Invalid agent id "${agent}". Use lowercase alphanumeric slugs (a-z, 0-9, -, _), not "all" or "none".`,
    );
  }
  const logPath = agentLogPath(projectDir, agent);
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  if (!fs.existsSync(logPath)) {
    fs.writeFileSync(logPath, "", "utf8");
  }
}

function appendLineSafe(filePath: string, line: string): void {
  const payload = `${line}\n`;
  let attempts = 0;
  while (true) {
    try {
      fs.appendFileSync(filePath, payload, "utf8");
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if ((code === "EBUSY" || code === "EPERM") && attempts < 3) {
        attempts += 1;
        const waitUntil = Date.now() + 15 * attempts;
        while (Date.now() < waitUntil) {
          // Brief synchronous backoff for transient Windows file locks
        }
        continue;
      }
      throw err;
    }
  }
}

export interface AppendCheckpointInput {
  projectDir: string;
  agent: string;
  type: CheckpointType;
  text: string;
  files?: string[];
  ref?: string | null;
  ts?: string;
}

export interface AppendCheckpointResult {
  record: CheckpointRecord;
  redactedSecretsCount: number;
}

export function appendCheckpoint(
  input: AppendCheckpointInput,
): AppendCheckpointResult {
  ensureInitialized(input.projectDir);

  if (!isValidAgentId(input.agent)) {
    throw new OneConnectError(
      "INVALID_AGENT",
      `Invalid agent id "${input.agent}". Use lowercase alphanumeric slugs (a-z, 0-9, -, _), not "all" or "none".`,
    );
  }
  if (!isValidCheckpointType(input.type)) {
    throw new OneConnectError(
      "INVALID_TYPE",
      `Invalid checkpoint type "${input.type}". Expected one of: ${CHECKPOINT_TYPES.join(", ")}.`,
    );
  }

  const trimmedText = input.text.trim();
  if (!trimmedText) {
    throw new OneConnectError(
      "EMPTY_TEXT",
      "Checkpoint text cannot be empty.",
    );
  }

  const { redacted, count } = redactSecrets(trimmedText);
  const normalizedFiles = (input.files ?? [])
    .map((f) => normalizeRelPath(f, input.projectDir))
    .filter(Boolean);

  const record: CheckpointRecord = {
    id: generateId(),
    ts: input.ts ?? new Date().toISOString(),
    agent: input.agent,
    type: input.type,
    text: redacted,
    files: Array.from(new Set(normalizedFiles)),
    ref: input.ref ?? null,
    stream: null,
  };

  const logPath = agentLogPath(input.projectDir, input.agent);
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  appendLineSafe(logPath, JSON.stringify(record));

  return { record, redactedSecretsCount: count };
}

export function listAgentIds(projectDir: string): string[] {
  const agentsDir = path.join(oneConnectDir(projectDir), AGENTS_DIR);
  if (!fs.existsSync(agentsDir)) {
    return [];
  }
  return fs
    .readdirSync(agentsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isValidAgentId(entry.name))
    .map((entry) => entry.name)
    .sort();
}

export interface ReadLogsResult {
  records: CheckpointRecord[];
  corruptLines: number;
}

export function readAgentLogs(projectDir: string, agent: string): ReadLogsResult {
  const logPath = agentLogPath(projectDir, agent);
  if (!fs.existsSync(logPath)) {
    return { records: [], corruptLines: 0 };
  }
  const content = fs.readFileSync(logPath, "utf8");
  const lines = content.split(/\r?\n/);
  const records: CheckpointRecord[] = [];
  let corruptLines = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line) as Partial<CheckpointRecord>;
      if (
        typeof parsed.id === "string" &&
        typeof parsed.ts === "string" &&
        typeof parsed.agent === "string" &&
        typeof parsed.type === "string" &&
        isValidCheckpointType(parsed.type) &&
        typeof parsed.text === "string"
      ) {
        records.push({
          id: parsed.id,
          ts: parsed.ts,
          agent: parsed.agent,
          type: parsed.type,
          text: parsed.text,
          files: Array.isArray(parsed.files)
            ? parsed.files.filter((f): f is string => typeof f === "string")
            : [],
          ref: typeof parsed.ref === "string" ? parsed.ref : null,
          stream: typeof parsed.stream === "string" ? parsed.stream : null,
        });
      } else {
        corruptLines += 1;
      }
    } catch {
      corruptLines += 1;
    }
  }

  return { records, corruptLines };
}
