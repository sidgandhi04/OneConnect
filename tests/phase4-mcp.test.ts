import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, describe, expect, it } from "vitest";
import { runDoctor, runInit, runUninstall } from "../src/cli/commands.js";

const CLI_ENTRY = path.resolve(process.cwd(), "dist", "cli", "index.js");
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-mcp-"));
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

describe("Phase 4: MCP stdio server and init --mcp", () => {
  it("registers MCP configs for all 7 tool adapters on init --mcp --tools all and cleans up byte-for-byte", async () => {
    const dir = makeTempDir();
    // Seed existing .mcp.json and .codex/config.toml to verify non-destructive merge/unmerge
    const origClaudeMcp =
      JSON.stringify(
        {
          mcpServers: {
            postgres: { command: "npx", args: ["-y", "pg-mcp"] },
          },
        },
        null,
        2,
      ) + "\n";
    fs.writeFileSync(path.join(dir, ".mcp.json"), origClaudeMcp, "utf8");

    const origCodexToml = 'model = "gpt-5"\n';
    fs.mkdirSync(path.join(dir, ".codex"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".codex", "config.toml"),
      origCodexToml,
      "utf8",
    );

    await runInit(
      { project: dir, yes: true, tools: "all", mcp: true },
      makeSilentIo().io,
    );

    // Check every tool's exact MCP format
    const claudeMcp = JSON.parse(
      fs.readFileSync(path.join(dir, ".mcp.json"), "utf8"),
    );
    expect(claudeMcp.mcpServers.postgres).toBeDefined();
    expect(claudeMcp.mcpServers.oneconnect).toEqual({
      command: "oneconnect",
      args: ["mcp", "--agent", "claude-code"],
    });

    const opencodeCfg = JSON.parse(
      fs.readFileSync(path.join(dir, "opencode.json"), "utf8"),
    );
    expect(opencodeCfg.mcp.oneconnect).toEqual({
      type: "local",
      command: ["oneconnect", "mcp", "--agent", "opencode"],
      enabled: true,
    });

    const codexToml = fs.readFileSync(
      path.join(dir, ".codex", "config.toml"),
      "utf8",
    );
    expect(codexToml).toContain('model = "gpt-5"');
    expect(codexToml).toContain("[mcp_servers.oneconnect]");
    expect(codexToml).toContain('args = ["mcp", "--agent", "codex"]');

    const kiloCfg = JSON.parse(
      fs.readFileSync(path.join(dir, ".kilo", "kilo.jsonc"), "utf8"),
    );
    expect(kiloCfg.mcp.oneconnect).toEqual({
      type: "local",
      command: ["oneconnect", "mcp", "--agent", "kilo"],
      enabled: true,
    });

    const cursorMcp = JSON.parse(
      fs.readFileSync(path.join(dir, ".cursor", "mcp.json"), "utf8"),
    );
    expect(cursorMcp.mcpServers.oneconnect.args).toEqual([
      "mcp",
      "--agent",
      "cursor",
    ]);

    const agyMcp = JSON.parse(
      fs.readFileSync(path.join(dir, ".agents", "mcp_config.json"), "utf8"),
    );
    expect(agyMcp.mcpServers.oneconnect.args).toEqual([
      "mcp",
      "--agent",
      "antigravity",
    ]);

    const fbMcp = JSON.parse(
      fs.readFileSync(path.join(dir, ".agents", "mcp.json"), "utf8"),
    );
    expect(fbMcp.mcpServers.oneconnect.args).toEqual([
      "mcp",
      "--agent",
      "freebuff",
    ]);

    // Idempotent on second init
    const claudeMcpText1 = fs.readFileSync(path.join(dir, ".mcp.json"), "utf8");
    const codexToml1 = codexToml;
    await runInit(
      { project: dir, yes: true, tools: "all", mcp: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dir, ".mcp.json"), "utf8")).toBe(
      claudeMcpText1,
    );
    expect(
      fs.readFileSync(path.join(dir, ".codex", "config.toml"), "utf8"),
    ).toBe(codexToml1);

    // Doctor checks mcp:<adapter>
    const doc = makeSilentIo();
    expect(runDoctor({ project: dir }, doc.io)).toBe(0);
    const docText = doc.out.join("\n");
    expect(docText).toContain("[PASS] mcp:claude-code");
    expect(docText).toContain("[PASS] mcp:opencode");
    expect(docText).toContain("[PASS] mcp:codex");
    expect(docText).toContain("[PASS] mcp:kilo");
    expect(docText).toContain("[PASS] mcp:cursor");
    expect(docText).toContain("[PASS] mcp:antigravity");
    expect(docText).toContain("[PASS] mcp:freebuff");

    // Uninstall restores .mcp.json and .codex/config.toml byte-for-byte and removes created MCP files
    await runUninstall(
      { project: dir, yes: true, deleteData: true },
      makeSilentIo().io,
    );
    expect(fs.readFileSync(path.join(dir, ".mcp.json"), "utf8")).toBe(
      origClaudeMcp,
    );
    expect(
      fs.readFileSync(path.join(dir, ".codex", "config.toml"), "utf8"),
    ).toBe(origCodexToml);
    expect(fs.existsSync(path.join(dir, "opencode.json"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".cursor", "mcp.json"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".agents"))).toBe(false);
  });

  it("serves oc_list_agents, oc_checkpoint, oc_resume, oc_salvage, oc_set_group over MCP stdio", async () => {
    const dir = makeTempDir();
    execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
    await runInit({ project: dir, yes: true }, makeSilentIo().io);

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_ENTRY, "mcp", "--project", dir, "--agent", "opencode"],
    });
    const client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(transport);

    try {
      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "oc_checkpoint",
        "oc_list_agents",
        "oc_resume",
        "oc_salvage",
        "oc_set_group",
      ]);

      // Write checkpoints as antigravity and claude-code (explicit agent override)
      const cpAg = await client.callTool({
        name: "oc_checkpoint",
        arguments: {
          agent: "antigravity",
          type: "intent",
          text: "Refactor MCP handler",
          files: ["src/mcp.ts"],
        },
      });
      expect(cpAg.isError).toBeFalsy();

      await client.callTool({
        name: "oc_checkpoint",
        arguments: {
          agent: "claude-code",
          type: "note",
          text: "PRIVATE_CLAUDE_SECRET_NOTE",
        },
      });

      // Set a group
      const grpRes = await client.callTool({
        name: "oc_set_group",
        arguments: {
          name: "team-a",
          agents: ["antigravity", "opencode"],
        },
      });
      expect(JSON.stringify(grpRes.content)).toContain("antigravity, opencode");

      // List agents
      const listRes = await client.callTool({
        name: "oc_list_agents",
        arguments: {},
      });
      const listText = JSON.stringify(listRes.content);
      expect(listText).toContain("antigravity");
      expect(listText).toContain("claude-code");
      expect(listText).toContain("team-a");

      // Resume without scope fails safely
      const missingScope = await client.callTool({
        name: "oc_resume",
        arguments: {},
      });
      expect(missingScope.isError).toBe(true);

      // Scoped resume using group team-a (uses defaultAgent "opencode")
      const scopedResume = await client.callTool({
        name: "oc_resume",
        arguments: { group: "team-a" },
      });
      const resumeText = JSON.stringify(scopedResume.content);
      expect(resumeText).toContain("Refactor MCP handler");
      expect(resumeText).not.toContain("PRIVATE_CLAUDE_SECRET_NOTE");

      // Salvage
      const salvageRes = await client.callTool({
        name: "oc_salvage",
        arguments: { from: ["antigravity"] },
      });
      expect(JSON.stringify(salvageRes.content)).toContain("Refactor MCP handler");
    } finally {
      await client.close();
    }
  });
});
