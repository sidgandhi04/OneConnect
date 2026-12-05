import {
  OneConnectError,
  type GitChangedFile,
  type InterruptedIntent,
  type SalvageResult,
} from "../types.js";
import { findUnmatchedIntents, formatRelativeTime } from "./briefing.js";
import { collectGitState, pathKey } from "./git.js";
import {
  ensureInitialized,
  listAgentIds,
  readAgentLogs,
  readGroups,
} from "./storage.js";

export interface BuildSalvageOptions {
  projectDir: string;
  fromAgents?: string[];
  groupName?: string;
}

export function buildSalvage(options: BuildSalvageOptions): SalvageResult {
  const { projectDir, fromAgents, groupName } = options;
  ensureInitialized(projectDir);

  let resolvedAgents: string[] | undefined = fromAgents;
  if (groupName) {
    const groups = readGroups(projectDir);
    const members = groups[groupName.trim().toLowerCase()];
    if (!members || members.length === 0) {
      throw new OneConnectError(
        "GROUP_NOT_FOUND",
        `Group "${groupName}" not found or empty in .oneconnect/groups.json.`,
      );
    }
    resolvedAgents = members;
  }

  const isScoped = Boolean(resolvedAgents && resolvedAgents.length > 0);
  const selectedAgents = isScoped
    ? Array.from(new Set(resolvedAgents!))
    : listAgentIds(projectDir);

  const declaredFileKeys = new Set<string>();
  const unmatchedByAgent: Array<{
    agent: string;
    intents: ReturnType<typeof findUnmatchedIntents>;
  }> = [];

  for (const agentId of selectedAgents) {
    const { records } = readAgentLogs(projectDir, agentId);
    for (const r of records) {
      if (r.type === "intent" || r.type === "done") {
        for (const file of r.files) {
          declaredFileKeys.add(pathKey(file));
        }
      }
    }
    const unmatched = findUnmatchedIntents(records);
    if (unmatched.length > 0) {
      unmatchedByAgent.push({ agent: agentId, intents: unmatched });
    }
  }

  const git = collectGitState(projectDir);
  const attributedChanges: GitChangedFile[] = [];
  const rawUnattributed: GitChangedFile[] = [];

  for (const ch of git.changedFiles) {
    if (declaredFileKeys.has(pathKey(ch.path))) {
      attributedChanges.push(ch);
    } else {
      rawUnattributed.push(ch);
    }
  }

  const attributedByKey = new Map<string, GitChangedFile>();
  for (const ch of attributedChanges) {
    attributedByKey.set(pathKey(ch.path), ch);
  }

  const interrupted: InterruptedIntent[] = [];
  for (const entry of unmatchedByAgent) {
    for (const intent of entry.intents) {
      const matchingChanges: GitChangedFile[] = [];
      for (const f of intent.files) {
        const hit = attributedByKey.get(pathKey(f));
        if (hit) matchingChanges.push(hit);
      }
      interrupted.push({
        agent: entry.agent,
        intent,
        matchingChanges,
      });
    }
  }

  const unattributedChanges = isScoped ? [] : rawUnattributed;
  const unattributedCount = rawUnattributed.length;

  const lines: string[] = [
    "# OneConnect Salvage",
    "",
    git.isGitRepo
      ? `Git branch: \`${git.branch ?? "unknown"}\``
      : "Git: not a git repository",
    `Scope: ${selectedAgents.length > 0 ? selectedAgents.join(", ") : "(none)"}`,
  ];

  if (interrupted.length > 0) {
    lines.push("", "## ! Unfinished Intents");
    for (const item of interrupted) {
      const filesStr =
        item.intent.files.length > 0
          ? ` | declared: ${item.intent.files.join(", ")}`
          : "";
      const ago = formatRelativeTime(item.intent.ts);
      lines.push(
        `- **[${item.agent}]** \`${item.intent.id}\` (${ago}, ${item.intent.ts}): ${item.intent.text}${filesStr}`,
      );
      if (item.matchingChanges.length > 0) {
        for (const ch of item.matchingChanges) {
          const stat =
            ch.insertions !== null || ch.deletions !== null
              ? ` (+${ch.insertions ?? 0}/-${ch.deletions ?? 0})`
              : "";
          lines.push(`  - \`${ch.path}\` [${ch.status}]${stat}`);
        }
      } else if (git.isGitRepo && item.intent.files.length > 0) {
        lines.push("  - (no uncommitted changes on disk yet for declared file(s))");
      }
    }
  } else {
    lines.push("", "No unfinished intents found.");
  }

  if (git.isGitRepo) {
    lines.push("", "## Attributed Uncommitted Changes");
    if (attributedChanges.length > 0) {
      for (const ch of attributedChanges) {
        const stat =
          ch.insertions !== null || ch.deletions !== null
            ? ` (+${ch.insertions ?? 0}/-${ch.deletions ?? 0})`
            : "";
        lines.push(`- \`${ch.path}\` [${ch.status}]${stat}`);
      }
    } else {
      lines.push("- None");
    }

    if (unattributedCount > 0) {
      if (isScoped) {
        lines.push(
          "",
          `Unattributed changes: ${unattributedCount} other changed file(s) not attributed to the selected agents.`,
        );
      } else {
        lines.push("", "## Unattributed Changes");
        for (const ch of unattributedChanges) {
          lines.push(`- \`${ch.path}\` [${ch.status}]`);
        }
      }
    }
  }

  return {
    isGitRepo: git.isGitRepo,
    branch: git.branch,
    selectedAgents,
    interrupted,
    attributedChanges,
    unattributedChanges,
    unattributedCount,
    markdown: lines.join("\n"),
  };
}
