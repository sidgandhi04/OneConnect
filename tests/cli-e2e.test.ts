import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const CLI_ENTRY = path.resolve(process.cwd(), "dist", "cli", "index.js");
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-cli-e2e-"));
  tempDirs.push(dir);
  return dir;
}

function runCli(args: string[], env: Record<string, string | undefined> = {}) {
  const stdout = execFileSync(process.execPath, [CLI_ENTRY, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return stdout;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("CLI end-to-end (compiled dist/cli/index.js)", () => {
  it("runs init, checkpoint, resume --list, resume --from/--none, status, salvage, whoami, doctor, uninstall with --json", () => {
    const dir = makeTempDir();

    const initOut = JSON.parse(
      runCli(["init", "--yes", "--project", dir, "--json"]),
    );
    expect(initOut.ok).toBe(true);
    expect(initOut.writtenFiles).toContain("AGENTS.md");

    const whoOut = JSON.parse(
      runCli(["whoami", "--json"], { ONECONNECT_AGENT: "antigravity" }),
    );
    expect(whoOut.ok).toBe(true);
    expect(whoOut.agent).toBe("antigravity");

    const cpGoal = JSON.parse(
      runCli([
        "checkpoint",
        "--project",
        dir,
        "--agent",
        "antigravity",
        "--type",
        "goal",
        "--text",
        "Verify CLI end-to-end",
        "--json",
      ]),
    );
    expect(cpGoal.ok).toBe(true);
    expect(cpGoal.record.agent).toBe("antigravity");

    const cpIntent = JSON.parse(
      runCli([
        "checkpoint",
        "--project",
        dir,
        "--agent",
        "antigravity",
        "--type",
        "intent",
        "--text",
        "Editing app.ts",
        "--files",
        "src/app.ts",
        "--json",
      ]),
    );
    expect(cpIntent.ok).toBe(true);

    const listOut = JSON.parse(
      runCli([
        "resume",
        "--list",
        "--agent",
        "opencode",
        "--project",
        dir,
        "--json",
      ]),
    );
    expect(listOut.ok).toBe(true);
    expect(listOut.agents).toHaveLength(1);
    expect(listOut.agents[0].interruptedCount).toBe(1);

    const resumeOut = JSON.parse(
      runCli([
        "resume",
        "--agent",
        "opencode",
        "--from",
        "antigravity",
        "--project",
        dir,
        "--json",
      ]),
    );
    expect(resumeOut.ok).toBe(true);
    expect(resumeOut.interrupted).toHaveLength(1);

    const statusOut = JSON.parse(
      runCli(["status", "--project", dir, "--json"]),
    );
    expect(statusOut.ok).toBe(true);
    expect(statusOut.agents[0].agent).toBe("antigravity");

    const salvageOut = JSON.parse(
      runCli(["salvage", "--from", "antigravity", "--project", dir, "--json"]),
    );
    expect(salvageOut.ok).toBe(true);
    expect(salvageOut.interrupted).toHaveLength(1);

    const doctorOut = JSON.parse(
      runCli(["doctor", "--project", dir, "--json"]),
    );
    expect(doctorOut.ok).toBe(true);

    const uninstallOut = JSON.parse(
      runCli([
        "uninstall",
        "--yes",
        "--delete-data",
        "--project",
        dir,
        "--json",
      ]),
    );
    expect(uninstallOut.ok).toBe(true);
    expect(uninstallOut.data).toBe("deleted");
    expect(fs.existsSync(path.join(dir, "AGENTS.md"))).toBe(false);
  });
});
