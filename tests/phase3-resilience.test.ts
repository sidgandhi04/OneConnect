import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  runCheckpoint,
  runDoctor,
  runGroup,
  runInit,
  runResume,
  runSalvage,
  runStatus,
  runWatch,
} from "../src/cli/commands.js";
import { listAgents, readAgentLogs } from "../src/index.js";

const tempDirs: string[] = [];

function makeTempGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-p3-"));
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
  fs.writeFileSync(path.join(dir, "auth.ts"), "export const a = 1;\n", "utf8");
  fs.writeFileSync(path.join(dir, "billing.ts"), "export const b = 1;\n", "utf8");
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "init"], { cwd: dir, stdio: "ignore" });
  return dir;
}

function makeSilentIo() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: {
      stdout: (m: string) => out.push(m),
      stderr: (m: string) => err.push(m),
      isInteractive: false,
    },
    out,
    err,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 3: groups, local.json suggestions, watch, and polish", () => {
  it("manages groups via CLI and scopes resume and salvage to a group", async () => {
    const repo = makeTempGitRepo();
    await runInit({ project: repo, yes: true }, makeSilentIo().io);

    // Invalid group / agent rejected
    expect(() =>
      runGroup(
        { project: repo, action: "set", name: "all", members: "antigravity" },
        makeSilentIo().io,
      ),
    ).toThrow(/INVALID_GROUP|Invalid group/);
    expect(() =>
      runGroup(
        { project: repo, action: "set", name: "team-a", members: "bad agent!" },
        makeSilentIo().io,
      ),
    ).toThrow(/INVALID_AGENT|Invalid agent/);

    // Create team-a and team-b
    const setRes = makeSilentIo();
    runGroup(
      {
        project: repo,
        action: "set",
        name: "team-a",
        members: "antigravity,opencode",
      },
      setRes.io,
    );
    expect(setRes.out[0]).toContain("antigravity, opencode");

    runGroup(
      {
        project: repo,
        action: "set",
        name: "team-b",
        members: "claude-code,codex",
      },
      makeSilentIo().io,
    );

    const listGroupRes = makeSilentIo();
    runGroup({ project: repo, action: "list" }, listGroupRes.io);
    expect(listGroupRes.out.join("\n")).toContain("team-a: antigravity, opencode");
    expect(listGroupRes.out.join("\n")).toContain("team-b: claude-code, codex");

    // Record checkpoints & file changes
    runCheckpoint(
      {
        project: repo,
        agent: "antigravity",
        type: "intent",
        text: "Refactor auth",
        files: "auth.ts",
      },
      makeSilentIo().io,
    );
    runCheckpoint(
      {
        project: repo,
        agent: "opencode",
        type: "note",
        text: "Session store ready",
      },
      makeSilentIo().io,
    );
    runCheckpoint(
      {
        project: repo,
        agent: "claude-code",
        type: "intent",
        text: "Update billing",
        files: "billing.ts",
      },
      makeSilentIo().io,
    );
    fs.writeFileSync(path.join(repo, "auth.ts"), "export const a = 2;\n", "utf8");
    fs.writeFileSync(
      path.join(repo, "billing.ts"),
      "export const b = 2;\n",
      "utf8",
    );

    // Resume --group team-a excludes claude-code and billing.ts
    const resumeGroup = makeSilentIo();
    runResume(
      { project: repo, agent: "opencode", group: "team-a" },
      resumeGroup.io,
    );
    const briefText = resumeGroup.out.join("\n");
    expect(briefText).toContain("Refactor auth");
    expect(briefText).toContain("Session store ready");
    expect(briefText).toContain("auth.ts");
    expect(briefText).not.toContain("Update billing");
    expect(briefText).not.toContain("billing.ts");

    // Salvage --group team-a excludes billing.ts
    const salvageGroup = makeSilentIo();
    runSalvage({ project: repo, group: "team-a" }, salvageGroup.io);
    expect(salvageGroup.out.join("\n")).toContain("auth.ts");
    expect(salvageGroup.out.join("\n")).not.toContain("billing.ts");

    // Status displays groups
    const statusRes = makeSilentIo();
    runStatus({ project: repo }, statusRes.io);
    expect(statusRes.out.join("\n")).toContain("Groups: team-a (antigravity, opencode)");

    // Remove group
    const rmRes = makeSilentIo();
    runGroup(
      { project: repo, action: "remove", name: "team-b" },
      rmRes.io,
    );
    expect(rmRes.out[0]).toContain('Removed group "team-b"');
  });

  it("remembers local.json suggestions per agent without ever applying them silently", async () => {
    const repo = makeTempGitRepo();
    await runInit({ project: repo, yes: true }, makeSilentIo().io);

    runCheckpoint(
      { project: repo, agent: "antigravity", type: "goal", text: "Goal A" },
      makeSilentIo().io,
    );
    runGroup(
      { project: repo, action: "set", name: "team-a", members: "antigravity,opencode" },
      makeSilentIo().io,
    );

    // Resume from antigravity -> list suggests "from antigravity"
    runResume(
      { project: repo, agent: "opencode", from: "antigravity" },
      makeSilentIo().io,
    );
    const list1 = listAgents(repo, "opencode");
    expect(list1.suggestion).toBe("from antigravity");
    expect(list1.formatted).toContain("Same as last time: from antigravity");

    // Resume group team-a -> list suggests "team-a"
    runResume(
      { project: repo, agent: "opencode", group: "team-a" },
      makeSilentIo().io,
    );
    const list2 = listAgents(repo, "opencode");
    expect(list2.suggestion).toBe("team-a");
    expect(list2.formatted).toContain("Same as last time: team-a");

    // Never applied silently when scope flag is omitted
    expect(() =>
      runResume({ project: repo, agent: "opencode" }, makeSilentIo().io),
    ).toThrow(/MISSING_SCOPE|Specify a scope/);
  });

  it("snapshots uncommitted changes once per distinct diff in watch --once", async () => {
    const repo = makeTempGitRepo();
    await runInit({ project: repo, yes: true }, makeSilentIo().io);
    execFileSync("git", ["add", "AGENTS.md", ".gitignore"], {
      cwd: repo,
      stdio: "ignore",
    });
    execFileSync("git", ["commit", "-m", "add oneconnect"], {
      cwd: repo,
      stdio: "ignore",
    });

    // Clean tree -> no snapshot
    const cleanOut = makeSilentIo();
    await runWatch(
      { project: repo, agent: "cursor", once: true, json: true },
      cleanOut.io,
    );
    expect(JSON.parse(cleanOut.out.join("")).recorded).toBe(false);

    // Dirty tree -> snapshot recorded
    fs.writeFileSync(path.join(repo, "auth.ts"), "export const a = 9;\n", "utf8");
    const dirtyOut1 = makeSilentIo();
    await runWatch(
      { project: repo, agent: "cursor", once: true, json: true },
      dirtyOut1.io,
    );
    expect(JSON.parse(dirtyOut1.out.join("")).recorded).toBe(true);

    // Identical dirty tree -> skipped
    const dirtyOut2 = makeSilentIo();
    await runWatch(
      { project: repo, agent: "cursor", once: true, json: true },
      dirtyOut2.io,
    );
    expect(JSON.parse(dirtyOut2.out.join("")).recorded).toBe(false);

    // Another file changed -> new snapshot recorded
    fs.writeFileSync(
      path.join(repo, "billing.ts"),
      "export const b = 9;\n",
      "utf8",
    );
    const dirtyOut3 = makeSilentIo();
    await runWatch(
      { project: repo, agent: "cursor", once: true, json: true },
      dirtyOut3.io,
    );
    expect(JSON.parse(dirtyOut3.out.join("")).recorded).toBe(true);

    const { records } = readAgentLogs(repo, "cursor");
    expect(records).toHaveLength(2);
    expect(records[1].text).toContain("2 changed file(s)");
  });

  it("shows no-disk-diff hint on interrupted intent and doctor validates groups.json/local.json", async () => {
    const repo = makeTempGitRepo();
    await runInit({ project: repo, yes: true }, makeSilentIo().io);

    runCheckpoint(
      {
        project: repo,
        agent: "codex",
        type: "intent",
        text: "About to edit auth.ts",
        files: "auth.ts",
      },
      makeSilentIo().io,
    );

    const briefOut = makeSilentIo();
    runResume(
      { project: repo, agent: "claude-code", from: "codex" },
      briefOut.io,
    );
    expect(briefOut.out.join("\n")).toContain(
      "no uncommitted changes on disk yet for declared file(s)",
    );

    // Valid groups/local pass doctor
    expect(runDoctor({ project: repo }, makeSilentIo().io)).toBe(0);

    // Corrupt groups.json fails doctor
    fs.writeFileSync(
      path.join(repo, ".oneconnect", "groups.json"),
      "{bad",
      "utf8",
    );
    const docBad = makeSilentIo();
    expect(runDoctor({ project: repo }, docBad.io)).toBe(1);
    expect(docBad.out.join("\n")).toContain("[FAIL] groups");
  });
});
