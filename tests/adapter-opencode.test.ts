import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-opencode-"));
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

describe("OpenCode adapter", () => {
  it("detects opencode.json, installs command + skill with --agent opencode, is idempotent, and restores byte-for-byte", async () => {
    const dir = makeTempDir();
    const origConfig = '{\n  "$schema": "https://opencode.ai/config.json"\n}\n';
    fs.writeFileSync(path.join(dir, "opencode.json"), origConfig, "utf8");

    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    const cmdPath = path.join(dir, ".opencode", "commands", "resume-handoff.md");
    const skillPath = path.join(
      dir,
      ".opencode",
      "skills",
      "resume-handoff",
      "SKILL.md",
    );
    const pluginPath = path.join(dir, ".opencode", "plugins", "oneconnect.js");
    const cmd1 = fs.readFileSync(cmdPath, "utf8");
    const skill1 = fs.readFileSync(skillPath, "utf8");
    const plugin1 = fs.readFileSync(pluginPath, "utf8");
    expect(cmd1).toContain("--agent opencode");
    expect(skill1).toContain("--agent opencode");
    expect(plugin1).toContain("tool.execute.after");
    expect(plugin1).toContain("session.idle");

    // Init twice identical
    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(fs.readFileSync(cmdPath, "utf8")).toBe(cmd1);
    expect(fs.readFileSync(skillPath, "utf8")).toBe(skill1);
    expect(fs.readFileSync(pluginPath, "utf8")).toBe(plugin1);

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);
    expect(doc.out.join("\n")).toContain("[PASS] opencode:command");
    expect(doc.out.join("\n")).toContain("[PASS] opencode:skill");
    expect(doc.out.join("\n")).toContain("[PASS] opencode:plugin");
    expect(doc.out.join("\n")).toContain("[PASS] opencode:config");

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dir, "opencode.json"), "utf8")).toBe(
      origConfig,
    );
    expect(fs.existsSync(path.join(dir, ".opencode"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "AGENTS.md"))).toBe(false);
  });

  it("doctor catches missing command/skill and invalid opencode.json", async () => {
    const dir = makeTempDir();
    await runInit(
      { project: dir, yes: true, tools: "opencode" },
      makeSilentIo().io,
    );

    fs.unlinkSync(
      path.join(dir, ".opencode", "commands", "resume-handoff.md"),
    );
    fs.writeFileSync(path.join(dir, "opencode.json"), "{broken", "utf8");

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(1);
    const text = doc.out.join("\n");
    expect(text).toContain("[FAIL] opencode:command");
    expect(text).toContain("[FAIL] opencode:config");
  });
});
