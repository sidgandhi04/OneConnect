import {
  OneConnectError,
  type AgentSummary,
  type BriefingResult,
  type CheckpointRecord,
  type GitChangedFile,
  type InterruptedIntent,
  type ResumeScope,
} from "../types.js";
import { collectGitState, pathKey } from "./git.js";
import {
  ensureInitialized,
  listAgentIds,
  readAgentLogs,
  readConfig,
  readGroups,
  readLocalState,
  registerAgent,
  writeLocalState,
} from "./storage.js";

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function formatRelativeTime(
  isoTs: string | null,
  nowMs: number = Date.now(),
): string {
  if (!isoTs) return "never";
  const tsMs = Date.parse(isoTs);
  if (Number.isNaN(tsMs)) return "unknown";
  const diffSec = Math.max(0, Math.floor((nowMs - tsMs) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays} day${diffDays === 1 ? "" : "s"} ago`;
}

function truncateLine(text: string, maxLen = 72): string {
  const single = text.replace(/\s+/g, " ").trim();
  if (single.length <= maxLen) return single;
  return `${single.slice(0, maxLen - 3)}...`;
}

export function findUnmatchedIntents(
  records: CheckpointRecord[],
): CheckpointRecord[] {
  const doneRefs = new Set<string>();
  for (const r of records) {
    if (r.type === "done" && r.ref) {
      doneRefs.add(r.ref);
    }
  }
  return records.filter((r) => r.type === "intent" && !doneRefs.has(r.id));
}

export interface AgentListResult {
  agents: AgentSummary[];
  groups: Record<string, string[]>;
  suggestion: string | null;
  formatted: string;
}

export function listAgents(
  projectDir: string,
  currentAgent?: string,
  nowMs: number = Date.now(),
): AgentListResult {
  ensureInitialized(projectDir);
  const agentIds = listAgentIds(projectDir);
  const groups = readGroups(projectDir);
  const local = readLocalState(projectDir);

  const agents: AgentSummary[] = agentIds.map((agent) => {
    const { records } = readAgentLogs(projectDir, agent);
    const unmatched = findUnmatchedIntents(records);
    const latest = records.length > 0 ? records[records.length - 1] : null;
    const latestSummaryRecord =
      unmatched.length > 0
        ? unmatched[unmatched.length - 1]
        : latest && latest.type !== "goal"
          ? latest
          : [...records].reverse().find((r) => r.type === "handoff") ??
            [...records].reverse().find((r) => r.type === "goal") ??
            latest;

    return {
      agent,
      isCurrentAgent: Boolean(currentAgent && agent === currentAgent),
      lastActiveTs: latest ? latest.ts : null,
      lastActiveAgo: formatRelativeTime(latest ? latest.ts : null, nowMs),
      summary: latestSummaryRecord
        ? truncateLine(latestSummaryRecord.text, 64)
        : "(no checkpoints yet)",
      interruptedCount: unmatched.length,
      checkpointCount: records.length,
    };
  });

  let suggestion: string | null = null;
  if (currentAgent && local.lastSelection[currentAgent]) {
    const prev = local.lastSelection[currentAgent];
    if (prev.mode === "from" && prev.agents?.length) {
      suggestion = `from ${prev.agents.join(",")}`;
    } else if (prev.mode === "group" && prev.group) {
      suggestion = prev.group;
    } else if (prev.mode === "all" || prev.mode === "none") {
      suggestion = prev.mode;
    }
  }

  const lines: string[] = [];
  if (agents.length === 0) {
    lines.push("No agents have recorded memory in this project yet.");
    lines.push('Options: choose "none" to start fresh.');
  } else {
    lines.push("Agents with memory in this project:");
    agents.forEach((a, idx) => {
      const marker = a.isCurrentAgent ? " (this agent)" : "";
      const warn =
        a.interruptedCount > 0 ? "   ! interrupted work" : "";
      const paddedName = `${a.agent}${marker}`.padEnd(22, " ");
      const paddedAgo = `last active ${a.lastActiveAgo}`.padEnd(24, " ");
      lines.push(
        `  ${idx + 1}. ${paddedName} ${paddedAgo} "${a.summary}"${warn}`,
      );
    });
    const groupEntries = Object.entries(groups);
    if (groupEntries.length > 0) {
      lines.push(
        `Groups: ${groupEntries.map(([g, members]) => `${g} = ${members.join(", ")}`).join(" | ")}`,
      );
    }
    if (suggestion) {
      lines.push(`Same as last time: ${suggestion}`);
    }
    lines.push(
      'Options: choose numbers, agent names, a group name, "all", or "none".',
    );
  }

  return {
    agents,
    groups,
    suggestion,
    formatted: lines.join("\n"),
  };
}

function formatChangedFile(f: GitChangedFile): string {
  if (f.untracked) {
    return `- \`${f.path}\` (untracked)`;
  }
  const stat =
    f.insertions !== null || f.deletions !== null
      ? ` (+${f.insertions ?? 0}/-${f.deletions ?? 0})`
      : "";
  return `- \`${f.path}\` [${f.status}]${stat}`;
}

export interface BuildBriefingOptions {
  projectDir: string;
  requestingAgent: string;
  scope: ResumeScope;
  maxTokens?: number;
}

export function buildBriefing(options: BuildBriefingOptions): BriefingResult {
  const { projectDir, requestingAgent, scope } = options;
  ensureInitialized(projectDir);

  const config = readConfig(projectDir);
  const maxTokens = options.maxTokens ?? config.tokenBudget;

  // Record last selection suggestion for this requesting agent
  const local = readLocalState(projectDir);
  local.lastSelection[requestingAgent] = {
    mode: scope.mode,
    ...(scope.mode === "from" ? { agents: scope.agents } : {}),
    ...(scope.mode === "group"
      ? { group: scope.group, agents: scope.agents }
      : {}),
    updatedAt: new Date().toISOString(),
  };
  writeLocalState(projectDir, local);

  if (scope.mode === "none") {
    registerAgent(projectDir, requestingAgent);
    const markdown = [
      `# OneConnect Resume Briefing (${config.projectName})`,
      "",
      `Agent: \`${requestingAgent}\` | Scope: \`none\``,
      "",
      "Started fresh with no prior agent memory and no workspace diff loaded.",
    ].join("\n");

    return {
      projectName: config.projectName,
      requestingAgent,
      scope,
      includedAgents: [],
      interrupted: [],
      goals: [],
      decisions: [],
      nextSteps: [],
      handoffs: [],
      completedIntents: [],
      notes: [],
      attributedChanges: [],
      unattributedChanges: [],
      unattributedCount: 0,
      recentCommits: [],
      isGitRepo: false,
      branch: null,
      truncatedCount: 0,
      estimatedTokens: estimateTokens(markdown),
      maxTokens,
      markdown,
    };
  }

  let includedAgents: string[];
  if (scope.mode === "all") {
    includedAgents = listAgentIds(projectDir);
  } else if (scope.mode === "group") {
    const groups = readGroups(projectDir);
    const members = groups[scope.group];
    if (!members || members.length === 0) {
      throw new OneConnectError(
        "GROUP_NOT_FOUND",
        `Group "${scope.group}" not found or empty in .oneconnect/groups.json.`,
      );
    }
    includedAgents = Array.from(new Set(members));
  } else {
    includedAgents = Array.from(new Set(scope.agents));
  }

  const allRecords: CheckpointRecord[] = [];
  const interrupted: InterruptedIntent[] = [];
  const declaredFileKeys = new Set<string>();

  for (const agentId of includedAgents) {
    const { records } = readAgentLogs(projectDir, agentId);
    allRecords.push(...records);

    for (const r of records) {
      if (r.type === "intent" || r.type === "done") {
        for (const file of r.files) {
          declaredFileKeys.add(pathKey(file));
        }
      }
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

  for (const agentId of includedAgents) {
    const { records } = readAgentLogs(projectDir, agentId);
    const unmatched = findUnmatchedIntents(records);
    for (const intent of unmatched) {
      const matchingChanges: GitChangedFile[] = [];
      for (const f of intent.files) {
        const hit = attributedByKey.get(pathKey(f));
        if (hit) matchingChanges.push(hit);
      }
      interrupted.push({
        agent: agentId,
        intent,
        matchingChanges,
      });
    }
  }

  // Sort newest-first so truncation drops oldest items first
  const byNewest = [...allRecords].sort((a, b) =>
    a.ts === b.ts ? b.id.localeCompare(a.id) : b.ts.localeCompare(a.ts),
  );

  const goals = byNewest.filter((r) => r.type === "goal");
  const decisions = byNewest.filter((r) => r.type === "decision");
  const nextSteps = byNewest.filter((r) => r.type === "next");
  const handoffs = byNewest.filter((r) => r.type === "handoff");
  const unmatchedIds = new Set(interrupted.map((i) => i.intent.id));
  const completedIntents = byNewest.filter(
    (r) => r.type === "done" || (r.type === "intent" && !unmatchedIds.has(r.id)),
  );
  const notes = byNewest.filter((r) => r.type === "note");

  const scopeLabel =
    scope.mode === "all"
      ? "all"
      : scope.mode === "group"
        ? `group:${scope.group} (${includedAgents.join(", ")})`
        : includedAgents.join(", ");

  const exposeUnattributedPaths = scope.mode === "all";
  const unattributedChanges = exposeUnattributedPaths ? rawUnattributed : [];
  const unattributedCount = rawUnattributed.length;

  const { markdown, truncatedCount } = renderBudgetedMarkdown({
    projectName: config.projectName,
    requestingAgent,
    scopeLabel,
    includedAgents,
    interrupted,
    goals,
    decisions,
    nextSteps,
    handoffs,
    completedIntents,
    notes,
    attributedChanges,
    unattributedChanges,
    unattributedCount,
    exposeUnattributedPaths,
    recentCommits: git.recentCommits,
    isGitRepo: git.isGitRepo,
    branch: git.branch,
    maxTokens,
  });

  return {
    projectName: config.projectName,
    requestingAgent,
    scope,
    includedAgents,
    interrupted,
    goals,
    decisions,
    nextSteps,
    handoffs,
    completedIntents,
    notes,
    attributedChanges,
    unattributedChanges,
    unattributedCount,
    recentCommits: git.recentCommits,
    isGitRepo: git.isGitRepo,
    branch: git.branch,
    truncatedCount,
    estimatedTokens: estimateTokens(markdown),
    maxTokens,
    markdown,
  };
}

interface RenderParams {
  projectName: string;
  requestingAgent: string;
  scopeLabel: string;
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
  exposeUnattributedPaths: boolean;
  recentCommits: string[];
  isGitRepo: boolean;
  branch: string | null;
  maxTokens: number;
}

function renderBudgetedMarkdown(params: RenderParams): {
  markdown: string;
  truncatedCount: number;
} {
  const headerLines = [
    `# OneConnect Resume Briefing (${params.projectName})`,
    "",
    `Requesting agent: \`${params.requestingAgent}\` | Loaded scope: \`${params.scopeLabel}\``,
    params.isGitRepo
      ? `Git branch: \`${params.branch ?? "unknown"}\``
      : "Git: not a git repository",
  ];

  // Priority 1 (always kept): Interrupted Work
  const interruptedLines: string[] = [];
  if (params.interrupted.length > 0) {
    interruptedLines.push("", "## ! Interrupted Work (Inspect First)");
    interruptedLines.push(
      "The following intents started without a matching `done` checkpoint. Inspect these files first and either finish or revert them:",
    );
    for (const item of params.interrupted) {
      const filesPart =
        item.intent.files.length > 0
          ? ` | files: ${item.intent.files.map((f) => `\`${f}\``).join(", ")}`
          : "";
      const ago = formatRelativeTime(item.intent.ts);
      interruptedLines.push(
        `- **[${item.agent}]** \`${item.intent.id}\` (${ago}, ${item.intent.ts}): ${item.intent.text}${filesPart}`,
      );
      if (item.matchingChanges.length > 0) {
        for (const ch of item.matchingChanges) {
          interruptedLines.push(`  ${formatChangedFile(ch)}`);
        }
      } else if (params.isGitRepo && item.intent.files.length > 0) {
        interruptedLines.push(
          "  - (no uncommitted changes on disk yet for declared file(s))",
        );
      }
    }
  }

  // Priority 2 (always kept if present): Latest Goal
  const goalLines: string[] = [];
  if (params.goals.length > 0) {
    goalLines.push("", "## Goal");
    goalLines.push(`- **[${params.goals[0].agent}]** ${params.goals[0].text}`);
  }

  // Priority 3: Attributed Git Changes + Unattributed hint/list
  const gitLines: string[] = [];
  if (params.isGitRepo) {
    gitLines.push("", "## Workspace Changes (Scoped)");
    if (params.attributedChanges.length > 0) {
      for (const ch of params.attributedChanges) {
        gitLines.push(formatChangedFile(ch));
      }
    } else {
      gitLines.push("- No uncommitted changes attributed to the selected agents.");
    }
    if (params.unattributedCount > 0) {
      if (params.exposeUnattributedPaths) {
        gitLines.push("", "### Unattributed Changes");
        for (const ch of params.unattributedChanges) {
          gitLines.push(formatChangedFile(ch));
        }
      } else {
        gitLines.push(
          `- *Unattributed changes:* ${params.unattributedCount} other changed file(s) not attributed to the selected agents.`,
        );
      }
    }
  }

  const baseSections = [...headerLines, ...interruptedLines, ...goalLines, ...gitLines];
  let currentText = baseSections.join("\n");
  let truncatedCount = 0;

  // Remaining items added in priority order (newest-first within each bucket)
  const optionalSections: Array<{
    heading: string;
    items: string[];
  }> = [
    {
      heading: "## Next Steps",
      items: params.nextSteps.map(
        (r) => `- **[${r.agent}]** (${r.ts}) ${r.text}`,
      ),
    },
    {
      heading: "## Handoff Notes",
      items: params.handoffs.map(
        (r) => `- **[${r.agent}]** (${r.ts}) ${r.text}`,
      ),
    },
    {
      heading: "## Decisions",
      items: params.decisions.map(
        (r) => `- **[${r.agent}]** (${r.ts}) ${r.text}`,
      ),
    },
    {
      heading: "## Notes",
      items: params.notes.map(
        (r) => `- **[${r.agent}]** (${r.ts}) ${r.text}`,
      ),
    },
    {
      heading: "## Completed Intents & Activity",
      items: params.completedIntents.map((r) => {
        const filesPart =
          r.files.length > 0
            ? ` [${r.files.join(", ")}]`
            : "";
        return `- **[${r.agent}]** (${r.type}) ${r.text}${filesPart}`;
      }),
    },
    {
      heading: "## Recent Commits",
      items: params.recentCommits.map((c) => `- \`${c}\``),
    },
  ];

  const extraGoals = params.goals.slice(1).map(
    (r) => `- **[${r.agent}]** (${r.ts}) ${r.text}`,
  );
  if (extraGoals.length > 0) {
    optionalSections.splice(3, 0, {
      heading: "## Earlier Goals",
      items: extraGoals,
    });
  }

  const addedBlocks: string[] = [];
  for (const section of optionalSections) {
    if (section.items.length === 0) continue;
    const keptItems: string[] = [];
    for (const item of section.items) {
      const candidate = [
        currentText,
        ...addedBlocks,
        "",
        section.heading,
        ...keptItems,
        item,
      ].join("\n");
      if (estimateTokens(candidate) <= params.maxTokens) {
        keptItems.push(item);
      } else {
        truncatedCount += 1;
      }
    }
    if (keptItems.length > 0) {
      addedBlocks.push("", section.heading, ...keptItems);
    }
  }

  const finalLines = [currentText, ...addedBlocks];
  if (truncatedCount > 0) {
    finalLines.push(
      "",
      `*Note: ${truncatedCount} older item(s) omitted to stay within the ${params.maxTokens}-token budget (override with \`--max-tokens\`).*`,
    );
  }
  if (
    params.includedAgents.length > 0 &&
    params.interrupted.length === 0 &&
    params.goals.length === 0 &&
    params.decisions.length === 0 &&
    params.nextSteps.length === 0 &&
    params.handoffs.length === 0 &&
    params.completedIntents.length === 0 &&
    params.notes.length === 0
  ) {
    finalLines.push(
      "",
      "No checkpoints recorded yet for the selected agent(s).",
    );
  }

  return {
    markdown: finalLines.join("\n"),
    truncatedCount,
  };
}
