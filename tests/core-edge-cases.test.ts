import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  appendCheckpoint,
  buildBriefing,
  initStorage,
  readAgentLogs,
  redactSecrets,
  requireAgentIdentity,
  resolveAgentIdentity,
} from "../src/index.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oneconnect-edge-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Secret redaction", () => {
  it("redacts API keys, tokens, URLs with credentials, private keys, and .env secrets", () => {
    const sample = [
      "OPENAI_API_KEY=sk-proj-abc1234567890xyz9876",
      "ANTHROPIC_KEY=sk-ant-api03-1234567890abcdef123456",
      "GH_TOKEN=ghp_1234567890abcdefghijklmnop",
      "AWS=AKIAIOSFODNN7EXAMPLE",
      "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
      "DB=postgres://admin:supersecretpass@db.example.com:5432/prod",
      "MY_APP_SECRET='very_secret_value_123'",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIBAAJBALe\n-----END RSA PRIVATE KEY-----",
    ].join("\n");

    const { redacted, count } = redactSecrets(sample);
    expect(count).toBeGreaterThanOrEqual(7);
    expect(redacted).not.toContain("sk-proj-abc1234567890xyz9876");
    expect(redacted).not.toContain("sk-ant-api03-1234567890abcdef123456");
    expect(redacted).not.toContain("ghp_1234567890abcdefghijklmnop");
    expect(redacted).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(redacted).not.toContain("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9");
    expect(redacted).not.toContain("supersecretpass");
    expect(redacted).not.toContain("very_secret_value_123");
    expect(redacted).not.toContain("MIIBOgIBAAJBALe");
  });

  it("redacts secrets automatically inside appendCheckpoint", () => {
    const dir = makeTempDir();
    initStorage(dir);
    const res = appendCheckpoint({
      projectDir: dir,
      agent: "codex",
      type: "note",
      text: "Set STRIPE_SECRET_KEY=sk_live_abcdefghijklmnopqrstuv in .env",
    });
    expect(res.redactedSecretsCount).toBeGreaterThan(0);
    expect(res.record.text).not.toContain("sk_live_abcdefghijklmnopqrstuv");
    const { records } = readAgentLogs(dir, "codex");
    expect(records[0].text).not.toContain("sk_live_abcdefghijklmnopqrstuv");
  });
});

describe("Non-git folder and zero-commit git repo support", () => {
  it("works in a plain non-git folder", () => {
    const dir = makeTempDir();
    initStorage(dir);
    appendCheckpoint({
      projectDir: dir,
      agent: "antigravity",
      type: "goal",
      text: "Build CLI without git",
    });
    const briefing = buildBriefing({
      projectDir: dir,
      requestingAgent: "opencode",
      scope: { mode: "from", agents: ["antigravity"] },
    });
    expect(briefing.isGitRepo).toBe(false);
    expect(briefing.markdown).toContain("not a git repository");
    expect(briefing.markdown).toContain("Build CLI without git");
  });

  it("works in a git repo with zero commits", () => {
    const dir = makeTempDir();
    execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
    fs.writeFileSync(path.join(dir, "draft.ts"), "export const x = 1;\n", "utf8");

    initStorage(dir);
    appendCheckpoint({
      projectDir: dir,
      agent: "claude-code",
      type: "intent",
      text: "Creating initial draft.ts",
      files: ["draft.ts"],
    });
    const briefing = buildBriefing({
      projectDir: dir,
      requestingAgent: "codex",
      scope: { mode: "from", agents: ["claude-code"] },
    });
    expect(briefing.isGitRepo).toBe(true);
    expect(briefing.recentCommits).toEqual([]);
    expect(briefing.interrupted).toHaveLength(1);
    expect(briefing.attributedChanges.map((c) => c.path)).toEqual(["draft.ts"]);
  });
});

describe("Agent identity resolution and token budget truncation", () => {
  it("resolves known tool environment variables and rejects unknown identity", () => {
    expect(resolveAgentIdentity("Codex", {}).agent).toBe("codex");
    expect(
      resolveAgentIdentity(undefined, { ONECONNECT_AGENT: "opencode" }).agent,
    ).toBe("opencode");
    expect(resolveAgentIdentity(undefined, { CLAUDECODE: "1" }).agent).toBe(
      "claude-code",
    );
    expect(
      resolveAgentIdentity(undefined, { CODEX_THREAD_ID: "thread-1" }).agent,
    ).toBe("codex");
    expect(
      resolveAgentIdentity(undefined, { OPENCODE_CLIENT: "cli" }).agent,
    ).toBe("opencode");
    expect(resolveAgentIdentity(undefined, { CURSOR_AGENT: "1" }).agent).toBe(
      "cursor",
    );
    expect(
      resolveAgentIdentity(undefined, { KILO_DATA_DIR: "/tmp/kilo" }).agent,
    ).toBeNull();
    expect(() => requireAgentIdentity(undefined, {})).toThrow(/UNKNOWN_AGENT|Could not determine/);
  });

  it("truncates older notes newest-first while preserving interrupted work", () => {
    const dir = makeTempDir();
    initStorage(dir);
    appendCheckpoint({
      projectDir: dir,
      agent: "antigravity",
      type: "intent",
      text: "Critical unfinished refactor",
      files: ["src/core.ts"],
    });
    for (let i = 1; i <= 20; i++) {
      appendCheckpoint({
        projectDir: dir,
        agent: "antigravity",
        type: "note",
        text: `Note number ${i}: ${"detail ".repeat(20)}`,
        ts: new Date(Date.UTC(2026, 11, 5, 10, i, 0)).toISOString(),
      });
    }

    const briefing = buildBriefing({
      projectDir: dir,
      requestingAgent: "opencode",
      scope: { mode: "from", agents: ["antigravity"] },
      maxTokens: 300,
    });
    expect(briefing.truncatedCount).toBeGreaterThan(0);
    expect(briefing.markdown).toContain("Critical unfinished refactor");
    expect(briefing.markdown).toContain("Note number 20");
    expect(briefing.markdown).not.toContain("Note number 1:");
  });
});
