import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";
import { appendCheckpoint, buildBriefing } from "../src/index.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-freebuff-"));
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

describe("Freebuff adapter", () => {
  it("detects .agents/mcp.json, installs AGENTS.md + shared skill, is idempotent, and restores byte-for-byte", async () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, ".agents"), { recursive: true });
    const origMcp = JSON.stringify({ mcpServers: {} }, null, 2) + "\n";
    fs.writeFileSync(path.join(dir, ".agents", "mcp.json"), origMcp, "utf8");

    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    const agents1 = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    const skillPath = path.join(
      dir,
      ".agents",
      "skills",
      "resume-handoff",
      "SKILL.md",
    );
    const skill1 = fs.readFileSync(skillPath, "utf8");

    expect(agents1).toContain("freebuff");
    expect(skill1).toContain("freebuff");

    // Init twice identical
    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8")).toBe(agents1);
    expect(fs.readFileSync(skillPath, "utf8")).toBe(skill1);

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);
    const docText = doc.out.join("\n");
    expect(docText).toContain("[PASS] freebuff:instructions");
    expect(docText).toContain("[PASS] freebuff:skill");
    expect(docText).toContain("[PASS] freebuff:mcp");

    // Checkpoints and scoped resume work with agent "freebuff"
    appendCheckpoint({
      projectDir: dir,
      agent: "freebuff",
      type: "goal",
      text: "Verify Freebuff scoped memory",
    });
    const brief = buildBriefing({
      projectDir: dir,
      requestingAgent: "claude-code",
      scope: { mode: "from", agents: ["freebuff"] },
    });
    expect(brief.markdown).toContain("Verify Freebuff scoped memory");

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dir, ".agents", "mcp.json"), "utf8")).toBe(
      origMcp,
    );
    expect(fs.existsSync(skillPath)).toBe(false);
    expect(fs.existsSync(path.join(dir, "AGENTS.md"))).toBe(false);
  });

  it("does not false-detect Antigravity-only .agents/rules/ as Freebuff, and doctor catches invalid .agents/mcp.json", async () => {
    const agyOnlyDir = makeTempDir();
    fs.mkdirSync(path.join(agyOnlyDir, ".agents", "rules"), { recursive: true });
    const initRes = makeSilentIo();
    await runInit({ project: agyOnlyDir, yes: true, json: true }, initRes.io);
    const parsed = JSON.parse(initRes.out.join(""));
    expect(parsed.adapters).toContain("antigravity");
    expect(parsed.adapters).not.toContain("freebuff");

    const fbDir = makeTempDir();
    await runInit(
      { project: fbDir, yes: true, tools: "freebuff" },
      makeSilentIo().io,
    );
    fs.writeFileSync(
      path.join(fbDir, ".agents", "mcp.json"),
      "{invalid",
      "utf8",
    );
    const docFail = makeSilentIo();
    expect(runDoctor({ project: fbDir }, docFail.io)).toBe(1);
    expect(docFail.out.join("\n")).toContain("[FAIL] freebuff:mcp");
  });
});
