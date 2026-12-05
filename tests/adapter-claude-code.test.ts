import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";
import { handleHookEvent } from "../src/core/hooks.js";
import { appendCheckpoint, readAgentLogs } from "../src/core/storage.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-claude-"));
  tempDirs.push(dir);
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

describe("Claude Code adapter", () => {
  it("detects CLAUDE.md, bakes in --agent claude-code, is idempotent, passes doctor, and restores byte-for-byte", async () => {
    const dir = makeTempDir();
    const originalClaudeMd = "# Team Rules\nAlways run npm test.\n";
    fs.writeFileSync(path.join(dir, "CLAUDE.md"), originalClaudeMd, "utf8");

    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    const claudeAfter1 = fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8");
    const skillAfter1 = fs.readFileSync(
      path.join(dir, ".claude", "skills", "resume-handoff", "SKILL.md"),
      "utf8",
    );
    const settingsAfter1 = fs.readFileSync(
      path.join(dir, ".claude", "settings.json"),
      "utf8",
    );
    const agentsAfter1 = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");

    expect(claudeAfter1).toContain("<!-- oneconnect:start -->");
    expect(claudeAfter1).toContain("--agent claude-code");
    expect(skillAfter1).toContain("--agent claude-code");
    expect(settingsAfter1).toContain("oneconnect hook claude-code --event PostToolUse");
    expect(settingsAfter1).toContain("oneconnect hook claude-code --event Stop");

    // Init twice produces identical files
    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8")).toBe(
      claudeAfter1,
    );
    expect(
      fs.readFileSync(
        path.join(dir, ".claude", "skills", "resume-handoff", "SKILL.md"),
        "utf8",
      ),
    ).toBe(skillAfter1);
    expect(
      fs.readFileSync(path.join(dir, ".claude", "settings.json"), "utf8"),
    ).toBe(settingsAfter1);
    expect(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8")).toBe(
      agentsAfter1,
    );

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);
    const docText = doc.out.join("\n");
    expect(docText).toContain("[PASS] claude-code:instructions");
    expect(docText).toContain("[PASS] claude-code:skill");
    expect(docText).toContain("[PASS] claude-code:hooks");

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8")).toBe(
      originalClaudeMd,
    );
    expect(fs.existsSync(path.join(dir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "AGENTS.md"))).toBe(false);
  });

  it("handles CLAUDE.local.md and .claude/CLAUDE.md when root CLAUDE.md is absent", async () => {
    const dirLocal = makeTempDir();
    const origLocal = "# Local Claude prefs\r\nUse pnpm.\r\n";
    fs.writeFileSync(path.join(dirLocal, "CLAUDE.local.md"), origLocal, "utf8");

    await runInit({ project: dirLocal, yes: true }, makeSilentIo().io);
    expect(fs.existsSync(path.join(dirLocal, "CLAUDE.md"))).toBe(false);
    expect(fs.readFileSync(path.join(dirLocal, "CLAUDE.local.md"), "utf8")).toContain(
      "--agent claude-code",
    );
    expect(runDoctor({ project: dirLocal }, makeSilentIo().io)).toBe(0);

    await runUninstall(
      { project: dirLocal, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dirLocal, "CLAUDE.local.md"), "utf8")).toBe(
      origLocal,
    );

    const dirDotClaude = makeTempDir();
    const origDotClaude = "# Dot Claude\nKeep clean";
    fs.mkdirSync(path.join(dirDotClaude, ".claude"), { recursive: true });
    fs.writeFileSync(
      path.join(dirDotClaude, ".claude", "CLAUDE.md"),
      origDotClaude,
      "utf8",
    );

    await runInit({ project: dirDotClaude, yes: true }, makeSilentIo().io);
    expect(
      fs.readFileSync(path.join(dirDotClaude, ".claude", "CLAUDE.md"), "utf8"),
    ).toContain("--agent claude-code");
    await runUninstall(
      { project: dirDotClaude, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(
      fs.readFileSync(path.join(dirDotClaude, ".claude", "CLAUDE.md"), "utf8"),
    ).toBe(origDotClaude);
  });

  it("preserves existing .claude/settings.json user config and hooks across init and uninstall", async () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
    const originalSettings =
      JSON.stringify(
        {
          permissions: {
            allow: ["Bash(npm test)"],
          },
          hooks: {
            PreToolUse: [
              {
                matcher: "Bash",
                hooks: [{ type: "command", command: "./scripts/guard.sh" }],
              },
            ],
            PostToolUse: [
              {
                matcher: "Edit|Write",
                hooks: [{ type: "command", command: "npx prettier --write" }],
              },
            ],
          },
        },
        null,
        4,
      ) + "\n";

    fs.writeFileSync(
      path.join(dir, ".claude", "settings.json"),
      originalSettings,
      "utf8",
    );

    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    const mergedText = fs.readFileSync(
      path.join(dir, ".claude", "settings.json"),
      "utf8",
    );
    const merged = JSON.parse(mergedText);
    expect(merged.permissions.allow).toEqual(["Bash(npm test)"]);
    expect(merged.hooks.PreToolUse).toHaveLength(1);
    expect(merged.hooks.PostToolUse).toHaveLength(2);

    // Init twice is idempotent
    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(
      fs.readFileSync(path.join(dir, ".claude", "settings.json"), "utf8"),
    ).toBe(mergedText);

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(
      fs.readFileSync(path.join(dir, ".claude", "settings.json"), "utf8"),
    ).toBe(originalSettings);
  });

  it("relies on AGENTS.md when no CLAUDE.md exists, and doctor catches failure modes", async () => {
    const parent = makeTempDir();
    const project = path.join(parent, "sub-repo");
    fs.mkdirSync(project, { recursive: true });

    await runInit(
      { project, yes: true, tools: "claude-code" },
      makeSilentIo().io,
    );
    expect(fs.existsSync(path.join(project, "CLAUDE.md"))).toBe(false);
    expect(fs.existsSync(path.join(project, "AGENTS.md"))).toBe(true);
    expect(runDoctor({ project }, makeSilentIo().io)).toBe(0);

    // Ancestor CLAUDE.md shadowing warning
    fs.writeFileSync(path.join(parent, "CLAUDE.md"), "# Parent rules\n", "utf8");
    const docWarn = makeSilentIo();
    expect(runDoctor({ project }, docWarn.io)).toBe(0);
    expect(docWarn.out.join("\n")).toContain("[WARN] claude-code:instructions");

    // Project CLAUDE.md with @AGENTS.md passes doctor
    fs.writeFileSync(path.join(project, "CLAUDE.md"), "@AGENTS.md\n", "utf8");
    const docImport = makeSilentIo();
    expect(runDoctor({ project }, docImport.io)).toBe(0);
    expect(docImport.out.join("\n")).toContain("[PASS] claude-code:instructions");

    // Project CLAUDE.md without markers or @AGENTS.md fails doctor
    fs.writeFileSync(path.join(project, "CLAUDE.md"), "# Unrelated\n", "utf8");
    const docFail = makeSilentIo();
    expect(runDoctor({ project }, docFail.io)).toBe(1);
    expect(docFail.out.join("\n")).toContain("[FAIL] claude-code:instructions");

    // Corrupted .claude/settings.json fails doctor
    fs.writeFileSync(
      path.join(project, ".claude", "settings.json"),
      "{bad json",
      "utf8",
    );
    const docBadJson = makeSilentIo();
    expect(runDoctor({ project }, docBadJson.io)).toBe(1);
    expect(docBadJson.out.join("\n")).toContain("[FAIL] claude-code:hooks");
  });

  it("records hook checkpoints on PostToolUse, Stop (only after edits), and SessionEnd", async () => {
    const dir = makeTempDir();
    await runInit(
      { project: dir, yes: true, tools: "claude-code" },
      makeSilentIo().io,
    );

    // Stop without prior edits should not spam
    const stopNoEdit = handleHookEvent({
      tool: "claude-code",
      event: "Stop",
      project: dir,
      stdinText: JSON.stringify({ cwd: dir, hook_event_name: "Stop" }),
    });
    expect(stopNoEdit.recorded).toBe(false);

    // PostToolUse ignores .oneconnect/ internal files
    const ignoredEdit = handleHookEvent({
      tool: "claude-code",
      event: "PostToolUse",
      project: dir,
      stdinText: JSON.stringify({
        cwd: dir,
        tool_name: "Write",
        tool_input: { file_path: path.join(dir, ".oneconnect", "config.json") },
      }),
    });
    expect(ignoredEdit.recorded).toBe(false);

    // PostToolUse records real source edit
    const editRes = handleHookEvent({
      tool: "claude-code",
      event: "PostToolUse",
      stdinText: JSON.stringify({
        cwd: dir,
        tool_name: "Edit",
        tool_input: { file_path: path.join(dir, "src", "server.ts") },
      }),
    });
    expect(editRes.recorded).toBe(true);

    // Stop after edits records a turn summary
    const stopAfterEdit = handleHookEvent({
      tool: "claude-code",
      event: "Stop",
      stdinText: JSON.stringify({ cwd: dir, hook_event_name: "Stop" }),
    });
    expect(stopAfterEdit.recorded).toBe(true);

    // Open intent + SessionEnd notes open intent count
    appendCheckpoint({
      projectDir: dir,
      agent: "claude-code",
      type: "intent",
      text: "Working on route handler",
      files: ["src/routes.ts"],
    });
    const endRes = handleHookEvent({
      tool: "claude-code",
      event: "SessionEnd",
      stdinText: JSON.stringify({ cwd: dir, hook_event_name: "SessionEnd" }),
    });
    expect(endRes.recorded).toBe(true);

    const { records } = readAgentLogs(dir, "claude-code");
    expect(records.map((r) => r.type)).toEqual(["done", "note", "intent", "note"]);
    expect(records[0].files).toEqual(["src/server.ts"]);
    expect(records[3].text).toContain("1 open intent(s)");

    // Also verify compiled CLI `hook claude-code` over stdin
    const cliOut = execFileSync(
      process.execPath,
      [
        path.resolve(process.cwd(), "dist", "cli", "index.js"),
        "hook",
        "claude-code",
        "--event",
        "PostToolUse",
        "--json",
      ],
      {
        encoding: "utf8",
        input: JSON.stringify({
          cwd: dir,
          tool_name: "Write",
          tool_input: { file_path: path.join(dir, "src", "cli-hook.ts") },
        }),
      },
    );
    const parsed = JSON.parse(cliOut);
    expect(parsed.ok).toBe(true);
    expect(parsed.recorded).toBe(true);
  });
});
