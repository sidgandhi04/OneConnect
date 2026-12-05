import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";
import { handleHookEvent } from "../src/core/hooks.js";
import { readAgentLogs } from "../src/core/storage.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-agy-"));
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

describe("Antigravity adapter", () => {
  it("installs .agents/rules, skills, hooks.json, updates GEMINI.md if present, and restores byte-for-byte", async () => {
    const dir = makeTempDir();
    const origGemini = "# Workspace Gemini Rules\nUse strict types.\n";
    const origHooks =
      JSON.stringify(
        {
          "lint-checker": {
            PostToolUse: [
              {
                matcher: "run_command",
                hooks: [{ type: "command", command: "./lint.sh" }],
              },
            ],
          },
        },
        null,
        2,
      ) + "\n";

    fs.writeFileSync(path.join(dir, "GEMINI.md"), origGemini, "utf8");
    fs.mkdirSync(path.join(dir, ".agents"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".agents", "hooks.json"), origHooks, "utf8");

    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    const rule1 = fs.readFileSync(
      path.join(dir, ".agents", "rules", "oneconnect.md"),
      "utf8",
    );
    const skill1 = fs.readFileSync(
      path.join(dir, ".agents", "skills", "resume-handoff", "SKILL.md"),
      "utf8",
    );
    const hooks1 = fs.readFileSync(
      path.join(dir, ".agents", "hooks.json"),
      "utf8",
    );
    const gemini1 = fs.readFileSync(path.join(dir, "GEMINI.md"), "utf8");

    expect(rule1).toContain("--agent antigravity");
    expect(skill1).toContain("name: resume-handoff");
    expect(hooks1).toContain('"oneconnect"');
    expect(hooks1).toContain('"lint-checker"');
    expect(gemini1).toContain("<!-- oneconnect:start -->");
    expect(gemini1).toContain("--agent antigravity");

    // Idempotent
    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(
      fs.readFileSync(path.join(dir, ".agents", "hooks.json"), "utf8"),
    ).toBe(hooks1);
    expect(fs.readFileSync(path.join(dir, "GEMINI.md"), "utf8")).toBe(gemini1);

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);
    const docText = doc.out.join("\n");
    expect(docText).toContain("[PASS] antigravity:rule");
    expect(docText).toContain("[PASS] antigravity:gemini-md");
    expect(docText).toContain("[PASS] antigravity:skill");
    expect(docText).toContain("[PASS] antigravity:hooks");

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dir, "GEMINI.md"), "utf8")).toBe(
      origGemini,
    );
    expect(
      fs.readFileSync(path.join(dir, ".agents", "hooks.json"), "utf8"),
    ).toBe(origHooks);
    expect(
      fs.existsSync(path.join(dir, ".agents", "rules", "oneconnect.md")),
    ).toBe(false);
    expect(fs.existsSync(path.join(dir, ".agents", "skills"))).toBe(false);
  });

  it("handles Antigravity camelCase hook payloads and multi-tool --tools all", async () => {
    const dir = makeTempDir();
    await runInit(
      { project: dir, yes: true, tools: "all" },
      makeSilentIo().io,
    );

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);

    const postRes = handleHookEvent({
      tool: "antigravity",
      event: "PostToolUse",
      stdinText: JSON.stringify({
        cwd: dir,
        hookEventName: "PostToolUse",
        toolCall: {
          id: "toolu_1",
          name: "write_to_file",
          args: { TargetFile: path.join(dir, "src", "agy.ts") },
        },
      }),
    });
    expect(postRes.recorded).toBe(true);
    expect(postRes.stdoutJson).toEqual({});

    const stopRes = handleHookEvent({
      tool: "antigravity",
      event: "Stop",
      stdinText: JSON.stringify({ cwd: dir, hookEventName: "Stop" }),
    });
    expect(stopRes.recorded).toBe(true);
    expect(stopRes.stdoutJson).toEqual({});

    const { records } = readAgentLogs(dir, "antigravity");
    expect(records.map((r) => r.type)).toEqual(["done", "note"]);
    expect(records[0].files).toEqual(["src/agy.ts"]);

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.existsSync(path.join(dir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".opencode"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".codex"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".kilo"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".cursor"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".agents"))).toBe(false);
  });
});
