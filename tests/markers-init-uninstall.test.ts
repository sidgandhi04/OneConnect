import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-init-"));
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

describe("init idempotency, doctor, and byte-exact uninstall", () => {
  it("produces identical files when init runs twice", async () => {
    const dir = makeTempDir();
    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    const agentsFirst = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    const gitignoreFirst = fs.readFileSync(path.join(dir, ".gitignore"), "utf8");
    const configFirst = fs.readFileSync(
      path.join(dir, ".oneconnect", "config.json"),
      "utf8",
    );

    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    expect(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8")).toBe(
      agentsFirst,
    );
    expect(fs.readFileSync(path.join(dir, ".gitignore"), "utf8")).toBe(
      gitignoreFirst,
    );
    expect(
      fs.readFileSync(path.join(dir, ".oneconnect", "config.json"), "utf8"),
    ).toBe(configFirst);
  });

  it("restores existing AGENTS.md byte-for-byte on uninstall (LF, CRLF, and no trailing newline)", async () => {
    const variants = [
      "# Project Rules\nKeep tests fast.\n",
      "# Project Rules\nNo trailing newline",
      "# Project Rules\r\nWindows CRLF lines.\r\n",
      "",
    ];

    for (const original of variants) {
      const dir = makeTempDir();
      const agentsPath = path.join(dir, "AGENTS.md");
      fs.writeFileSync(agentsPath, original, "utf8");

      await runInit({ project: dir, yes: true }, makeSilentIo().io);
      const afterInit = fs.readFileSync(agentsPath, "utf8");
      expect(afterInit).toContain("<!-- oneconnect:start -->");
      expect(afterInit).toContain("<!-- oneconnect:end -->");

      await runUninstall(
        { project: dir, yes: true, keepData: true },
        makeSilentIo().io,
      );
      expect(fs.existsSync(agentsPath)).toBe(true);
      expect(fs.readFileSync(agentsPath, "utf8")).toBe(original);
      expect(fs.existsSync(path.join(dir, ".oneconnect", "config.json"))).toBe(
        true,
      );
    }
  });

  it("deletes AGENTS.md and .oneconnect/ when created by init and --delete-data is passed", async () => {
    const dir = makeTempDir();
    await runInit({ project: dir, yes: true }, makeSilentIo().io);
    expect(fs.existsSync(path.join(dir, "AGENTS.md"))).toBe(true);

    const doc = makeSilentIo();
    const docCode = runDoctor({ project: dir }, doc.io);
    expect(docCode).toBe(0);
    expect(doc.out.join("\n")).toContain("[PASS] storage");
    expect(doc.out.join("\n")).toContain("[PASS] adapter:agents-md");

    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.existsSync(path.join(dir, "AGENTS.md"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".gitignore"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".oneconnect"))).toBe(false);
  });
});
