import { collectGitState } from "./git.js";
import {
  appendCheckpoint,
  ensureInitialized,
  readLocalState,
  writeLocalState,
} from "./storage.js";

export interface WatchSnapshotOptions {
  projectDir: string;
  agent: string;
}

export interface WatchSnapshotResult {
  recorded: boolean;
  reason: string;
  changedFiles: string[];
  checkpointId?: string;
}

/**
 * Captures one lightweight workspace snapshot of uncommitted changed files.
 * Skips writing if not a git repo, if working tree is clean, or if the changed-file
 * signature matches the last recorded watch snapshot for this agent.
 */
export function runWatchSnapshot(
  options: WatchSnapshotOptions,
): WatchSnapshotResult {
  const { projectDir, agent } = options;
  ensureInitialized(projectDir);

  const git = collectGitState(projectDir);
  if (!git.isGitRepo) {
    return {
      recorded: false,
      reason: "Not a git repository",
      changedFiles: [],
    };
  }

  if (git.changedFiles.length === 0) {
    return {
      recorded: false,
      reason: "Working tree is clean",
      changedFiles: [],
    };
  }

  const sortedEntries = [...git.changedFiles]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((f) => `${f.status}:${f.path}`);
  const signature = sortedEntries.join("|");
  const changedFiles = git.changedFiles.map((f) => f.path);

  const local = readLocalState(projectDir);
  const prev = local.lastWatchSnapshot?.[agent];
  if (prev && prev.signature === signature) {
    return {
      recorded: false,
      reason: "No changes since last watch snapshot",
      changedFiles,
    };
  }

  const previewLimit = 12;
  const preview = changedFiles.slice(0, previewLimit).join(", ");
  const extra =
    changedFiles.length > previewLimit
      ? ` (+${changedFiles.length - previewLimit} more)`
      : "";

  const cp = appendCheckpoint({
    projectDir,
    agent,
    type: "note",
    text: `Watch snapshot: ${changedFiles.length} changed file(s): ${preview}${extra}`,
  });

  local.lastWatchSnapshot = {
    ...(local.lastWatchSnapshot ?? {}),
    [agent]: { signature, ts: cp.record.ts },
  };
  writeLocalState(projectDir, local);

  return {
    recorded: true,
    reason: `Recorded snapshot (${changedFiles.length} changed file(s))`,
    changedFiles,
    checkpointId: cp.record.id,
  };
}
