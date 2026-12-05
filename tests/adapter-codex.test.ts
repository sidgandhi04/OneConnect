import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";
import { handleHookEvent } from "../src/core/hooks.js";
import { readAgentLogs } from "../src/core/storage.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-codex-"));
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

describe("Codex adapter", () => {
  it("handles non-empty AGENTS.override.md, .codex/hooks.json merge/unmerge, idempotency, and byte-exact uninstall", async () => {
    const dir = makeTempDir();
    const origOverride = "# Codex Override\nPrefer vitest.\n";
    const origHooks =
      JSON.stringify(
        {
          SessionStart: [
            {
              matcher: ".*",
              hooks: [{ type: "command", command: "echo hi", timeout: 10 }],
            },
          ],
        },
        null,
        2,
      ) + "\n";

    fs.writeFileSync(path.join(dir, "AGENTS.override.md"), origOverride, "utf8");
    fs.mkdirSync(path.join(dir, ".codex"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".codex", "hooks.json"), origHooks, "utf8");

    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    const overrideAfter1 = fs.readFileSync(
      path.join(dir, "AGENTS.override.md"),
      "utf8",
    );
    const hooksAfter1 = fs.readFileSync(
      path.join(dir, ".codex", "hooks.json"),
      "utf8",
    );
    expect(overrideAfter1).toContain("--agent codex");
    expect(hooksAfter1).toContain("oneconnect hook codex --event PostToolUse");
    expect(hooksAfter1).toContain("echo hi");
    expect(
      fs.existsSync(
        path.join(dir, ".agents", "skills", "resume-handoff", "SKILL.md"),
      ),
    ).toBe(true);

    // Init twice identical
    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(fs.readFileSync(path.join(dir, "AGENTS.override.md"), "utf8")).toBe(
      overrideAfter1,
    );
    expect(
      fs.readFileSync(path.join(dir, ".codex", "hooks.json"), "utf8"),
    ).toBe(hooksAfter1);

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);
    const docText = doc.out.join("\n");
    expect(docText).toContain("[PASS] codex:instructions");
    expect(docText).toContain("[PASS] codex:hooks");
    expect(docText).toContain("[WARN] codex:trust");

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dir, "AGENTS.override.md"), "utf8")).toBe(
      origOverride,
    );
    expect(
      fs.readFileSync(path.join(dir, ".codex", "hooks.json"), "utf8"),
    ).toBe(origHooks);
    expect(fs.existsSync(path.join(dir, ".agents"))).toBe(false);
  });

  it("doctor catches missing markers in non-empty AGENTS.override.md and records Codex hooks", async () => {
    const dir = makeTempDir();
    await runInit(
      { project: dir, yes: true, tools: "codex" },
      makeSilentIo().io,
    );

    const postRes = handleHookEvent({
      tool: "codex",
      event: "PostToolUse",
      stdinText: JSON.stringify({
        event: "PostToolUse",
        cwd: dir,
        tool_name: "apply_patch",
        tool_input: { file_path: path.join(dir, "src", "codex.ts") },
      }),
    });
    expect(postRes.recorded).toBe(true);

    const stopRes = handleHookEvent({
      tool: "codex",
      event: "Stop",
      stdinText: JSON.stringify({ event: "Stop", cwd: dir }),
    });
    expect(stopRes.recorded).toBe(true);

    const { records } = readAgentLogs(dir, "codex");
    expect(records.map((r) => r.type)).toEqual(["done", "note"]);
    expect(records[0].files).toEqual(["src/codex.ts"]);

    // Non-empty AGENTS.override.md added later without markers fails doctor
    fs.writeFileSync(
      path.join(dir, "AGENTS.override.md"),
      "# Override without markers\n",
      "utf8",
    );
    const docFail = makeSilentIo();
    expect(runDoctor({ project: dir }, docFail.io)).toBe(1);
    expect(docFail.out.join("\n")).toContain("[FAIL] codex:instructions");
  });
});
