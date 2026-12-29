import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  runCheckpoint,
  runInit,
  runUninstall,
} from "../src/cli/commands.js";
import { handleHookEvent } from "../src/core/hooks.js";
import { readAgentLogs } from "../src/core/storage.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-notices-"));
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

describe("Init setup notices, JS plugins, and --files parsing", () => {
  it("prints [READY] or [ACTION] setup notices for every adapter on init (text and JSON)", async () => {
    const dir = makeTempDir();
    const textIo = makeSilentIo();
    await runInit(
      { project: dir, yes: true, tools: "all", mcp: true },
      textIo.io,
    );
    const output = textIo.out.join("\n");
    expect(output).toContain("Setup status:");
    expect(output).toContain("[READY] agents-md:");
    expect(output).toContain("[READY] claude-code:");
    expect(output).toContain("[READY] opencode:");
    expect(output).toContain("[READY] kilo:");
    expect(output).toContain("[READY] cursor:");
    expect(output).toContain("[READY] antigravity:");
    expect(output).toContain("[ACTION] codex:");
    expect(output).toContain("trusted in Codex");
    expect(output).toContain("[ACTION] freebuff:");
    expect(output).toContain("Settings > Hooks");

    const jsonIo = makeSilentIo();
    await runInit(
      { project: dir, yes: true, tools: "all", mcp: true, json: true },
      jsonIo.io,
    );
    const parsed = JSON.parse(jsonIo.out.join("\n")) as {
      setupNotices: Array<{ adapter: string; status: string; message: string }>;
    };
    const byId = new Map(parsed.setupNotices.map((n) => [n.adapter, n]));
    expect(byId.get("opencode")?.status).toBe("ready");
    expect(byId.get("kilo")?.status).toBe("ready");
    expect(byId.get("claude-code")?.status).toBe("ready");
    expect(byId.get("cursor")?.status).toBe("ready");
    expect(byId.get("antigravity")?.status).toBe("ready");
    expect(byId.get("codex")?.status).toBe("action_required");
    expect(byId.get("freebuff")?.status).toBe("action_required");
  });

  it("chains json-merge uninstall cleanly for kilo.jsonc when both instructions and MCP are written", async () => {
    const dir = makeTempDir();
    const orig = '{\n  "$schema": "https://app.kilo.ai/config.json"\n}\n';
    fs.writeFileSync(path.join(dir, "kilo.jsonc"), orig, "utf8");

    await runInit(
      { project: dir, yes: true, tools: "kilo", mcp: true },
      makeSilentIo().io,
    );
    const merged = JSON.parse(
      fs.readFileSync(path.join(dir, "kilo.jsonc"), "utf8"),
    ) as Record<string, unknown>;
    expect(merged.instructions).toEqual([".kilo/rules/oneconnect.md"]);
    expect(merged.mcp).toBeDefined();

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dir, "kilo.jsonc"), "utf8")).toBe(orig);
    expect(fs.existsSync(path.join(dir, ".kilo"))).toBe(false);
  });

  it("records opencode and kilo hook events automatically", async () => {
    const dir = makeTempDir();
    await runInit(
      { project: dir, yes: true, tools: "opencode,kilo" },
      makeSilentIo().io,
    );

    const ocEdit = handleHookEvent({
      tool: "opencode",
      event: "tool.execute.after",
      project: dir,
      stdinText: JSON.stringify({
        cwd: dir,
        tool_name: "edit",
        file_path: path.join(dir, "src", "app.js"),
      }),
    });
    expect(ocEdit.recorded).toBe(true);
    const ocStop = handleHookEvent({
      tool: "opencode",
      event: "session.idle",
      project: dir,
      stdinText: JSON.stringify({ cwd: dir }),
    });
    expect(ocStop.recorded).toBe(true);
    expect(readAgentLogs(dir, "opencode").records.length).toBe(2);

    const kiloEdit = handleHookEvent({
      tool: "kilo",
      event: "PostToolUse",
      project: dir,
      stdinText: JSON.stringify({
        cwd: dir,
        tool_name: "write",
        file_path: path.join(dir, "src", "tasks.js"),
      }),
    });
    expect(kiloEdit.recorded).toBe(true);
    const kiloStop = handleHookEvent({
      tool: "kilo",
      event: "Stop",
      project: dir,
      stdinText: JSON.stringify({ cwd: dir }),
    });
    expect(kiloStop.recorded).toBe(true);
    expect(readAgentLogs(dir, "kilo").records.length).toBe(2);
  });

  it("splits space-separated --files paths without breaking real filenames containing spaces", async () => {
    const dir = makeTempDir();
    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    runCheckpoint(
      {
        project: dir,
        agent: "opencode",
        type: "decision",
        text: "Updated multiple files",
        files: "src/tasks.js src/index.js tests/tasks.test.js",
      },
      makeSilentIo().io,
    );
    runCheckpoint(
      {
        project: dir,
        agent: "opencode",
        type: "note",
        text: "Documented plan",
        files: "docs/my notes.md",
      },
      makeSilentIo().io,
    );

    const { records } = readAgentLogs(dir, "opencode");
    expect(records[0].files).toEqual([
      "src/tasks.js",
      "src/index.js",
      "tests/tasks.test.js",
    ]);
    expect(records[1].files).toEqual(["docs/my notes.md"]);
  });
});
