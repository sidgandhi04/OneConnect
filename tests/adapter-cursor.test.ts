import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";
import { handleHookEvent } from "../src/core/hooks.js";
import { readAgentLogs } from "../src/core/storage.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-cursor-"));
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

describe("Cursor adapter", () => {
  it("installs .cursor/rules/oneconnect.mdc, .cursor/commands/, .cursor/hooks.json, and restores byte-for-byte", async () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, ".cursor"), { recursive: true });
    const origHooks =
      JSON.stringify(
        {
          version: 1,
          hooks: {
            beforeShellExecution: [{ command: "python3 check.py" }],
          },
        },
        null,
        2,
      ) + "\n";
    fs.writeFileSync(path.join(dir, ".cursor", "hooks.json"), origHooks, "utf8");

    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    const ruleText = fs.readFileSync(
      path.join(dir, ".cursor", "rules", "oneconnect.mdc"),
      "utf8",
    );
    const cmdText = fs.readFileSync(
      path.join(dir, ".cursor", "commands", "resume-handoff.md"),
      "utf8",
    );
    const hooksText = fs.readFileSync(
      path.join(dir, ".cursor", "hooks.json"),
      "utf8",
    );
    expect(ruleText).toContain("alwaysApply: true");
    expect(ruleText).toContain("--agent cursor");
    expect(cmdText).toContain("--agent cursor");
    expect(hooksText).toContain("oneconnect hook cursor --event afterFileEdit");
    expect(hooksText).toContain("oneconnect hook cursor --event stop");
    expect(hooksText).toContain("python3 check.py");

    // Idempotent
    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(
      fs.readFileSync(path.join(dir, ".cursor", "hooks.json"), "utf8"),
    ).toBe(hooksText);

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);
    expect(doc.out.join("\n")).toContain("[PASS] cursor:rule");
    expect(doc.out.join("\n")).toContain("[PASS] cursor:command");
    expect(doc.out.join("\n")).toContain("[PASS] cursor:hooks");

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(
      fs.readFileSync(path.join(dir, ".cursor", "hooks.json"), "utf8"),
    ).toBe(origHooks);
    expect(
      fs.existsSync(path.join(dir, ".cursor", "rules", "oneconnect.mdc")),
    ).toBe(false);
    expect(
      fs.existsSync(path.join(dir, ".cursor", "commands", "resume-handoff.md")),
    ).toBe(false);
  });

  it("records Cursor afterFileEdit and stop hook checkpoints and checks doctor failures", async () => {
    const dir = makeTempDir();
    await runInit(
      { project: dir, yes: true, tools: "cursor" },
      makeSilentIo().io,
    );

    const editRes = handleHookEvent({
      tool: "cursor",
      event: "afterFileEdit",
      project: dir,
      stdinText: JSON.stringify({
        hook_event_name: "afterFileEdit",
        file_path: path.join(dir, "src", "ui.tsx"),
      }),
    });
    expect(editRes.recorded).toBe(true);

    const stopRes = handleHookEvent({
      tool: "cursor",
      event: "stop",
      project: dir,
      stdinText: JSON.stringify({
        hook_event_name: "stop",
        status: "completed",
        loop_count: 0,
      }),
    });
    expect(stopRes.recorded).toBe(true);
    expect(stopRes.stdoutJson).toEqual({});

    const { records } = readAgentLogs(dir, "cursor");
    expect(records.map((r) => r.type)).toEqual(["done", "note"]);
    expect(records[0].files).toEqual(["src/ui.tsx"]);

    fs.writeFileSync(
      path.join(dir, ".cursor", "hooks.json"),
      "{invalid",
      "utf8",
    );
    const docFail = makeSilentIo();
    expect(runDoctor({ project: dir }, docFail.io)).toBe(1);
    expect(docFail.out.join("\n")).toContain("[FAIL] cursor:hooks");
  });
});
