import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";
import { PACKAGE_NAME, PACKAGE_VERSION } from "../src/meta.js";

const CLI_ENTRY = path.resolve(process.cwd(), "dist", "cli", "index.js");
const tempDirs: string[] = [];

function makeSpacedGitRepo(): string {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect space "));
  tempDirs.push(parent);
  const dir = path.join(parent, "my project folder");
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], {
    cwd: dir,
    stdio: "ignore",
  });
  execFileSync("git", ["config", "user.name", "Test User"], {
    cwd: dir,
    stdio: "ignore",
  });
  fs.writeFileSync(
    path.join(dir, "src", "my file.ts"),
    "export const v = 1;\r\n",
    "utf8",
  );
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "init"], { cwd: dir, stdio: "ignore" });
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

describe("Spaces in paths, Windows CRLF restoration, and doctor --report", () => {
  it("handles spaces in project paths and file names across CLI, hooks, MCP, and CRLF uninstall", async () => {
    const dir = makeSpacedGitRepo();

    // Seed CRLF original files across multiple adapters
    const origAgents = "# Rules\r\nKeep clean.\r\n";
    const origClaude = "# Claude\r\nUse vitest.\r\n";
    const origGemini = "# Gemini\r\nUse TS.\r\n";
    const origOverride = "# Codex\r\nStrict mode.\r\n";
    const origCodexToml = 'model = "gpt-5"\r\n';
    const origSettings =
      JSON.stringify({ permissions: { allow: ["Bash(npm test)"] } }, null, 2).replace(/\n/g, "\r\n") +
      "\r\n";

    fs.writeFileSync(path.join(dir, "AGENTS.md"), origAgents, "utf8");
    fs.writeFileSync(path.join(dir, "CLAUDE.md"), origClaude, "utf8");
    fs.writeFileSync(path.join(dir, "GEMINI.md"), origGemini, "utf8");
    fs.writeFileSync(
      path.join(dir, "AGENTS.override.md"),
      origOverride,
      "utf8",
    );
    fs.mkdirSync(path.join(dir, ".codex"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".codex", "config.toml"),
      origCodexToml,
      "utf8",
    );
    fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".claude", "settings.json"),
      origSettings,
      "utf8",
    );

    await runInit(
      { project: dir, yes: true, tools: "all", mcp: true },
      makeSilentIo().io,
    );

    // Checkpoint & hook with spaces in both project dir and file name
    execFileSync(
      process.execPath,
      [
        CLI_ENTRY,
        "checkpoint",
        "--project",
        dir,
        "--agent",
        "antigravity",
        "--type",
        "intent",
        "--text",
        "Edit spaced file",
        "--files",
        "src/my file.ts",
      ],
      { encoding: "utf8" },
    );

    fs.writeFileSync(
      path.join(dir, "src", "my file.ts"),
      "export const v = 2;\r\n",
      "utf8",
    );

    const hookOut = execFileSync(
      process.execPath,
      [CLI_ENTRY, "hook", "claude-code", "--event", "PostToolUse", "--json"],
      {
        encoding: "utf8",
        input: JSON.stringify({
          cwd: dir,
          tool_name: "Edit",
          tool_input: { file_path: path.join(dir, "src", "my file.ts") },
        }),
      },
    );
    expect(JSON.parse(hookOut).recorded).toBe(true);

    const resumeOut = execFileSync(
      process.execPath,
      [
        CLI_ENTRY,
        "resume",
        "--project",
        dir,
        "--agent",
        "opencode",
        "--from",
        "antigravity",
      ],
      { encoding: "utf8" },
    );
    expect(resumeOut).toContain("src/my file.ts");

    // Live MCP stdio server with spaces in --project path
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_ENTRY, "mcp", "--project", dir, "--agent", "cursor"],
    });
    const client = new Client({ name: "space-test", version: "1.0.0" });
    await client.connect(transport);
    try {
      const listRes = await client.callTool({
        name: "oc_list_agents",
        arguments: {},
      });
      expect(JSON.stringify(listRes.content)).toContain("antigravity");
    } finally {
      await client.close();
    }

    // doctor --report prints copyable summary
    const docReport = makeSilentIo();
    expect(runDoctor({ project: dir, report: true }, docReport.io)).toBe(0);
    const reportText = docReport.out.join("\n");
    expect(reportText).toContain("=== OneConnect Doctor Report ===");
    expect(reportText).toContain(`package: ${PACKAGE_NAME}@${PACKAGE_VERSION}`);
    expect(reportText).toContain("mcpEnabled: true");
    expect(reportText).toContain("[PASS] storage");

    // Uninstall restores CRLF originals byte-for-byte
    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8")).toBe(
      origAgents,
    );
    expect(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8")).toBe(
      origClaude,
    );
    expect(fs.readFileSync(path.join(dir, "GEMINI.md"), "utf8")).toBe(
      origGemini,
    );
    expect(fs.readFileSync(path.join(dir, "AGENTS.override.md"), "utf8")).toBe(
      origOverride,
    );
    expect(
      fs.readFileSync(path.join(dir, ".codex", "config.toml"), "utf8"),
    ).toBe(origCodexToml);
    expect(
      fs.readFileSync(path.join(dir, ".claude", "settings.json"), "utf8"),
    ).toBe(origSettings);
  });
});
