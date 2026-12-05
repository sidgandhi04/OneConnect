import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const CLI_ENTRY = path.resolve(process.cwd(), "dist", "cli", "index.js");
const tempDirs: string[] = [];

function makeTempGitProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-flow-"));
  tempDirs.push(dir);
  execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "dev@example.com"], {
    cwd: dir,
    stdio: "ignore",
  });
  execFileSync("git", ["config", "user.name", "Dev"], {
    cwd: dir,
    stdio: "ignore",
  });
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "src", "auth.ts"),
    "export function verifyToken() { return false; }\n",
    "utf8",
  );
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "initial"], {
    cwd: dir,
    stdio: "ignore",
  });
  return dir;
}

function cli(args: string[]): string {
  return execFileSync(process.execPath, [CLI_ENTRY, ...args], {
    encoding: "utf8",
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Section 15 6-step handoff journey (compiled CLI)", () => {
  it("completes init -> agent A mid-edit cutoff -> agent B resumes A -> agent C starts clean with --none", () => {
    const project = makeTempGitProject();

    // 1. Run init in a sample project
    const initText = cli(["init", "--yes", "--project", project]);
    expect(initText).toContain("In any agent, type: resume handoff");

    // 2. Start a task in agent A (antigravity) and log checkpoints
    cli([
      "checkpoint",
      "--project",
      project,
      "--agent",
      "antigravity",
      "--type",
      "goal",
      "--text",
      "Implement JWT token verification",
    ]);
    cli([
      "checkpoint",
      "--project",
      project,
      "--agent",
      "antigravity",
      "--type",
      "decision",
      "--text",
      "Use HS256 with rotating secret",
    ]);
    cli([
      "checkpoint",
      "--project",
      project,
      "--agent",
      "antigravity",
      "--type",
      "intent",
      "--text",
      "Editing verifyToken in src/auth.ts",
      "--files",
      "src/auth.ts",
    ]);

    // 3. Stop A mid-edit (leave uncommitted change on disk with no done checkpoint)
    fs.writeFileSync(
      path.join(project, "src", "auth.ts"),
      "export function verifyToken() { return true; // partial edit }\n",
      "utf8",
    );

    // 4. Open agent B (opencode), list agents, and choose A (antigravity)
    const listOut = cli([
      "resume",
      "--list",
      "--agent",
      "opencode",
      "--project",
      project,
    ]);
    expect(listOut).toContain("antigravity");
    expect(listOut).toContain("! interrupted work");

    // 5. B loads briefing from A, sees goal + interrupted edit + src/auth.ts diff
    const briefB = cli([
      "resume",
      "--agent",
      "opencode",
      "--from",
      "antigravity",
      "--project",
      project,
    ]);
    expect(briefB).toContain("Implement JWT token verification");
    expect(briefB).toContain("Use HS256 with rotating secret");
    expect(briefB).toContain("Interrupted Work");
    expect(briefB).toContain("src/auth.ts");

    // 6. Open agent C (cursor) working on something unrelated, choose --none
    const briefC = cli([
      "resume",
      "--agent",
      "cursor",
      "--none",
      "--project",
      project,
    ]);
    expect(briefC).toContain("Started fresh");
    expect(briefC).not.toContain("Implement JWT token verification");
    expect(briefC).not.toContain("Use HS256");
    expect(briefC).not.toContain("src/auth.ts");
  });
});
