import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  appendCheckpoint,
  buildBriefing,
  buildSalvage,
  initStorage,
  listAgents,
} from "../src/index.js";

const tempDirs: string[] = [];

function makeTempGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-scoping-"));
  tempDirs.push(dir);
  execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], {
    cwd: dir,
    stdio: "ignore",
  });
  execFileSync("git", ["config", "user.name", "Test User"], {
    cwd: dir,
    stdio: "ignore",
  });
  fs.mkdirSync(path.join(dir, "src", "auth"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src", "webhooks"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src", "billing"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "src", "auth", "middleware.ts"),
    "export const auth = () => false;\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "src", "webhooks", "retry.ts"),
    "export const retry = () => 0;\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "src", "billing", "invoice.ts"),
    "export const invoice = () => null;\n",
    "utf8",
  );
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "initial commit"], {
    cwd: dir,
    stdio: "ignore",
  });
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Four-agent scoping and interrupted-work salvage", () => {
  it("isolates memory and git diffs across four simulated agents", () => {
    const repo = makeTempGitRepo();
    initStorage(repo, { gitignore: true });

    // Agent 1: antigravity works on auth and gets cut off mid-edit
    appendCheckpoint({
      projectDir: repo,
      agent: "antigravity",
      type: "goal",
      text: "Migrate auth middleware to session tokens",
    });
    appendCheckpoint({
      projectDir: repo,
      agent: "antigravity",
      type: "decision",
      text: "Use HttpOnly cookies for session tokens",
    });
    const agIntent = appendCheckpoint({
      projectDir: repo,
      agent: "antigravity",
      type: "intent",
      text: "Editing middleware.ts to verify session cookies",
      files: ["src/auth/middleware.ts"],
    });
    // Simulate cutoff before done: modify src/auth/middleware.ts on disk
    fs.writeFileSync(
      path.join(repo, "src", "auth", "middleware.ts"),
      "export const auth = () => true; // WIP\n",
      "utf8",
    );

    // Agent 2: opencode works on auth session store (completed)
    appendCheckpoint({
      projectDir: repo,
      agent: "opencode",
      type: "goal",
      text: "Implement Redis session store",
    });
    const ocIntent = appendCheckpoint({
      projectDir: repo,
      agent: "opencode",
      type: "intent",
      text: "Add session store interface",
      files: ["src/auth/session.ts"],
    });
    appendCheckpoint({
      projectDir: repo,
      agent: "opencode",
      type: "done",
      ref: ocIntent.record.id,
      files: ["src/auth/session.ts"],
      text: "Session store interface added",
    });

    // Agent 3: claude-code works on payment webhook tests (unrelated group)
    appendCheckpoint({
      projectDir: repo,
      agent: "claude-code",
      type: "goal",
      text: "Write payment webhook integration tests",
    });
    appendCheckpoint({
      projectDir: repo,
      agent: "claude-code",
      type: "note",
      text: "SECRET_CLAUDE_MARKER: Stripe webhook signature check uses raw body",
    });

    // Agent 4: codex works on webhook retry logic (unrelated group)
    appendCheckpoint({
      projectDir: repo,
      agent: "codex",
      type: "goal",
      text: "Add exponential backoff to webhook retries",
    });
    appendCheckpoint({
      projectDir: repo,
      agent: "codex",
      type: "intent",
      text: "Updating retry.ts backoff loop",
      files: ["src/webhooks/retry.ts"],
    });
    fs.writeFileSync(
      path.join(repo, "src", "webhooks", "retry.ts"),
      "export const retry = () => 3;\n",
      "utf8",
    );

    // Unattributed change not declared by any agent
    fs.writeFileSync(
      path.join(repo, "src", "billing", "invoice.ts"),
      "export const invoice = () => 42;\n",
      "utf8",
    );

    // 1. resume --list shows all 4 agents and interrupted flags
    const listed = listAgents(repo, "opencode");
    expect(listed.agents.map((a) => a.agent)).toEqual([
      "antigravity",
      "claude-code",
      "codex",
      "opencode",
    ]);
    const agListEntry = listed.agents.find((a) => a.agent === "antigravity")!;
    const ocListEntry = listed.agents.find((a) => a.agent === "opencode")!;
    expect(agListEntry.interruptedCount).toBe(1);
    expect(ocListEntry.interruptedCount).toBe(0);
    expect(ocListEntry.isCurrentAgent).toBe(true);

    // 2. --from antigravity contains ONLY antigravity memory + declared file
    const fromAg = buildBriefing({
      projectDir: repo,
      requestingAgent: "opencode",
      scope: { mode: "from", agents: ["antigravity"] },
    });
    expect(fromAg.includedAgents).toEqual(["antigravity"]);
    expect(fromAg.interrupted).toHaveLength(1);
    expect(fromAg.interrupted[0].intent.id).toBe(agIntent.record.id);
    expect(fromAg.attributedChanges.map((c) => c.path)).toEqual([
      "src/auth/middleware.ts",
    ]);
    expect(fromAg.unattributedChanges).toEqual([]); // Never leak filenames in scoped mode
    expect(fromAg.unattributedCount).toBe(2); // retry.ts + invoice.ts
    expect(fromAg.markdown).toContain("Migrate auth middleware to session tokens");
    expect(fromAg.markdown).toContain("Interrupted Work");
    expect(fromAg.markdown).toContain("src/auth/middleware.ts");
    expect(fromAg.markdown).toContain("2 other changed file(s) not attributed");
    // Must contain nothing from the other three agents
    expect(fromAg.markdown).not.toContain("Redis session store");
    expect(fromAg.markdown).not.toContain("SECRET_CLAUDE_MARKER");
    expect(fromAg.markdown).not.toContain("exponential backoff");
    expect(fromAg.markdown).not.toContain("src/webhooks/retry.ts");
    expect(fromAg.markdown).not.toContain("src/billing/invoice.ts");

    // 3. --none outputs no agent memory and no diff
    const noneBrief = buildBriefing({
      projectDir: repo,
      requestingAgent: "cursor",
      scope: { mode: "none" },
    });
    expect(noneBrief.includedAgents).toEqual([]);
    expect(noneBrief.attributedChanges).toEqual([]);
    expect(noneBrief.unattributedChanges).toEqual([]);
    expect(noneBrief.recentCommits).toEqual([]);
    expect(noneBrief.markdown).not.toContain("Migrate auth middleware");
    expect(noneBrief.markdown).not.toContain("SECRET_CLAUDE_MARKER");
    expect(noneBrief.markdown).not.toContain("src/auth/middleware.ts");
    expect(noneBrief.markdown).not.toContain("src/webhooks/retry.ts");
    // Registered cursor in the project
    expect(
      fs.existsSync(path.join(repo, ".oneconnect", "agents", "cursor", "log.jsonl")),
    ).toBe(true);

    // 4. --all contains all agents and exposes unattributed changes
    const allBrief = buildBriefing({
      projectDir: repo,
      requestingAgent: "opencode",
      scope: { mode: "all" },
    });
    expect(allBrief.markdown).toContain("Migrate auth middleware");
    expect(allBrief.markdown).toContain("Redis session store");
    expect(allBrief.markdown).toContain("SECRET_CLAUDE_MARKER");
    expect(allBrief.markdown).toContain("exponential backoff");
    expect(allBrief.unattributedChanges.map((c) => c.path)).toEqual([
      "src/billing/invoice.ts",
    ]);
    expect(allBrief.markdown).toContain("src/billing/invoice.ts");

    // 5. salvage --from antigravity shows only antigravity interrupted intent & file
    const salvageAg = buildSalvage({
      projectDir: repo,
      fromAgents: ["antigravity"],
    });
    expect(salvageAg.interrupted).toHaveLength(1);
    expect(salvageAg.attributedChanges.map((c) => c.path)).toEqual([
      "src/auth/middleware.ts",
    ]);
    expect(salvageAg.unattributedChanges).toEqual([]);
    expect(salvageAg.markdown).not.toContain("src/webhooks/retry.ts");
  });
});
