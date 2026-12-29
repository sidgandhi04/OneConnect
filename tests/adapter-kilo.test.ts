import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-kilo-"));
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

describe("Kilo Code adapter", () => {
  it("targets .kilo/ layout without creating legacy .kilocode/ when absent", async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, "kilo.jsonc"), "{}\n", "utf8");

    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    expect(fs.existsSync(path.join(dir, ".kilocode"))).toBe(false);
    const rulePath = path.join(dir, ".kilo", "rules", "oneconnect.md");
    const cmdPath = path.join(dir, ".kilo", "commands", "resume-handoff.md");
    const skillPath = path.join(
      dir,
      ".kilo",
      "skills",
      "resume-handoff",
      "SKILL.md",
    );
    const pluginPath = path.join(dir, ".kilo", "plugins", "oneconnect.js");
    const rule1 = fs.readFileSync(rulePath, "utf8");
    const plugin1 = fs.readFileSync(pluginPath, "utf8");
    expect(rule1).toContain("--agent kilo");
    expect(fs.readFileSync(cmdPath, "utf8")).toContain("--agent kilo");
    expect(fs.readFileSync(skillPath, "utf8")).toContain("--agent kilo");
    expect(plugin1).toContain("tool.execute.after");
    expect(plugin1).toContain("session.idle");
    expect(
      JSON.parse(fs.readFileSync(path.join(dir, "kilo.jsonc"), "utf8")),
    ).toEqual({ instructions: [".kilo/rules/oneconnect.md"] });

    // Idempotent
    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(fs.readFileSync(rulePath, "utf8")).toBe(rule1);
    expect(fs.readFileSync(pluginPath, "utf8")).toBe(plugin1);

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);
    expect(doc.out.join("\n")).toContain("[PASS] kilo:rule");
    expect(doc.out.join("\n")).toContain("[PASS] kilo:command");
    expect(doc.out.join("\n")).toContain("[PASS] kilo:skill");
    expect(doc.out.join("\n")).toContain("[PASS] kilo:plugin");
    expect(doc.out.join("\n")).toContain("[PASS] kilo:instructions");

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.existsSync(path.join(dir, ".kilo"))).toBe(false);
    expect(fs.readFileSync(path.join(dir, "kilo.jsonc"), "utf8")).toBe("{}\n");
  });

  it("writes legacy .kilocode/ files only when .kilocode/ exists and warns on precedence", async () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, ".kilocode", "rules"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".kilocode", "rules", "style.md"),
      "# Style\n",
      "utf8",
    );
    fs.writeFileSync(path.join(dir, "kilo.jsonc"), "{}\n", "utf8");
    fs.mkdirSync(path.join(dir, ".kilo"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".kilo", "kilo.jsonc"), "{}\n", "utf8");

    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(
      fs.readFileSync(
        path.join(dir, ".kilocode", "rules", "oneconnect.md"),
        "utf8",
      ),
    ).toContain("--agent kilo");
    expect(
      fs.readFileSync(
        path.join(dir, ".kilocode", "workflows", "resume-handoff.md"),
        "utf8",
      ),
    ).toContain("--agent kilo");

    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);
    expect(doc.out.join("\n")).toContain("[PASS] kilo:legacy");
    expect(doc.out.join("\n")).toContain("[WARN] kilo:config-precedence");

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(
      fs.existsSync(path.join(dir, ".kilocode", "rules", "oneconnect.md")),
    ).toBe(false);
    expect(
      fs.readFileSync(path.join(dir, ".kilocode", "rules", "style.md"), "utf8"),
    ).toBe("# Style\n");
  });
});
