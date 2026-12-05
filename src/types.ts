export const CHECKPOINT_TYPES = [
  "goal",
  "intent",
  "done",
  "decision",
  "note",
  "next",
  "handoff",
] as const;

export type CheckpointType = (typeof CHECKPOINT_TYPES)[number];

export const KNOWN_AGENTS = [
  "antigravity",
  "opencode",
  "claude-code",
  "codex",
  "cursor",
  "kilo",
  "freebuff",
  "gemini-cli",
  "windsurf",
  "cline",
  "copilot",
] as const;

export type KnownAgentId = (typeof KNOWN_AGENTS)[number];

export interface CheckpointRecord {
  id: string;
  ts: string;
  agent: string;
  type: CheckpointType;
  text: string;
  files: string[];
  ref: string | null;
  stream: string | null;
}

export interface ProjectConfig {
  schemaVersion: 1;
  projectName: string;
  triggerPhrases: string[];
  tokenBudget: number;
  gitignore: boolean;
}

export type GroupsMap = Record<string, string[]>;

export interface LastSelectionEntry {
  mode: "from" | "all" | "none" | "group";
  agents?: string[];
  group?: string;
  updatedAt: string;
}

export interface LocalState {
  lastSelection: Record<string, LastSelectionEntry>;
  lastWatchSnapshot?: Record<string, { signature: string; ts: string }>;
}

export type ResumeScope =
  | { mode: "from"; agents: string[] }
  | { mode: "group"; group: string; agents: string[] }
  | { mode: "all" }
  | { mode: "none" };

export interface GitChangedFile {
  path: string;
  status: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  insertions: number | null;
  deletions: number | null;
}

export interface GitState {
  isGitRepo: boolean;
  branch: string | null;
  changedFiles: GitChangedFile[];
  recentCommits: string[];
}

export interface AgentSummary {
  agent: string;
  isCurrentAgent: boolean;
  lastActiveTs: string | null;
  lastActiveAgo: string;
  summary: string;
  interruptedCount: number;
  checkpointCount: number;
}

export interface InterruptedIntent {
  agent: string;
  intent: CheckpointRecord;
  matchingChanges: GitChangedFile[];
}

export interface BriefingResult {
  projectName: string;
  requestingAgent: string;
  scope: ResumeScope;
  includedAgents: string[];
  interrupted: InterruptedIntent[];
  goals: CheckpointRecord[];
  decisions: CheckpointRecord[];
  nextSteps: CheckpointRecord[];
  handoffs: CheckpointRecord[];
  completedIntents: CheckpointRecord[];
  notes: CheckpointRecord[];
  attributedChanges: GitChangedFile[];
  unattributedChanges: GitChangedFile[];
  unattributedCount: number;
  recentCommits: string[];
  isGitRepo: boolean;
  branch: string | null;
  truncatedCount: number;
  estimatedTokens: number;
  maxTokens: number;
  markdown: string;
}

export interface SalvageResult {
  isGitRepo: boolean;
  branch: string | null;
  selectedAgents: string[];
  interrupted: InterruptedIntent[];
  attributedChanges: GitChangedFile[];
  unattributedChanges: GitChangedFile[];
  unattributedCount: number;
  markdown: string;
}

export class OneConnectError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "OneConnectError";
    this.code = code;
  }
}
