#!/usr/bin/env node
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { CLI_BIN, PACKAGE_VERSION } from "../meta.js";
import { OneConnectError } from "../types.js";
import { getBooleanFlag, getStringFlag, parseArgs } from "./args.js";
import {
  runCheckpoint,
  runDoctor,
  runGroup,
  runHook,
  runInit,
  runMcp,
  runResume,
  runSalvage,
  runStatus,
  runUninstall,
  runWatch,
  runWhoami,
} from "./commands.js";

const VERSION = PACKAGE_VERSION;

const HELP_TEXT = `${CLI_BIN} v${VERSION} — Agent-scoped task memory & handoff CLI

Usage:
  ${CLI_BIN} <command> [options]

Commands:
  init         Detect tools, create .oneconnect/, write adapters & markers ([--mcp])
  checkpoint   Append a checkpoint (--agent, --type, --text, [--files], [--ref])
  resume       List agents (--list) or load scoped briefing (--from|--all|--none|--group)
  status       Show agents, groups, last checkpoints, interrupted intents, and git state
  salvage      Show unfinished intents and matching uncommitted changes
  group        Manage named agent groups (set <name> <a,b> | list | remove <name>)
  watch        Lightweight background snapshotter (--agent, [--interval 300], [--once])
  whoami       Print the agent id OneConnect assumes here and why
  doctor       Verify setup per tool and print fixes
  uninstall    Remove marker-wrapped blocks and files added by init
  hook         Handle lifecycle hook payloads from stdin (--event)
  mcp          Start the OneConnect MCP stdio server ([--agent <id>])

Global options:
  --project <path>   Override working directory
  --json             Machine-readable JSON output
  --help, -h         Show help
  --version, -v      Show version`;

function readStdinIfPiped(): string {
  if (process.stdin.isTTY) return "";
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  let jsonOutput = false;
  try {
    const parsed = parseArgs(argv);
    jsonOutput = Boolean(getBooleanFlag(parsed.flags, "json"));

    if (getBooleanFlag(parsed.flags, "version")) {
      process.stdout.write(`${VERSION}\n`);
      return 0;
    }

    const command = parsed.positionals[0];
    if (!command || getBooleanFlag(parsed.flags, "help")) {
      process.stdout.write(`${HELP_TEXT}\n`);
      return 0;
    }

    const project = getStringFlag(parsed.flags, "project");
    const agent = getStringFlag(parsed.flags, "agent");

    switch (command) {
      case "init":
        return await runInit({
          project,
          yes: getBooleanFlag(parsed.flags, "yes"),
          gitignore: getBooleanFlag(parsed.flags, "gitignore"),
          tools: getStringFlag(parsed.flags, "tools"),
          mcp: getBooleanFlag(parsed.flags, "mcp"),
          json: jsonOutput,
        });

      case "checkpoint":
        return runCheckpoint({
          project,
          agent,
          type: getStringFlag(parsed.flags, "type"),
          text: getStringFlag(parsed.flags, "text"),
          files: getStringFlag(parsed.flags, "files"),
          ref: getStringFlag(parsed.flags, "ref"),
          json: jsonOutput,
        });

      case "resume":
        return runResume({
          project,
          agent,
          list: getBooleanFlag(parsed.flags, "list"),
          from: getStringFlag(parsed.flags, "from"),
          all: getBooleanFlag(parsed.flags, "all"),
          none: getBooleanFlag(parsed.flags, "none"),
          group: getStringFlag(parsed.flags, "group"),
          maxTokens: getStringFlag(parsed.flags, "max-tokens"),
          json: jsonOutput,
        });

      case "status":
        return runStatus({ project, json: jsonOutput });

      case "salvage":
        return runSalvage({
          project,
          from: getStringFlag(parsed.flags, "from"),
          group: getStringFlag(parsed.flags, "group"),
          json: jsonOutput,
        });

      case "group":
        return runGroup({
          project,
          action: parsed.positionals[1],
          name: parsed.positionals[2],
          members: parsed.positionals[3],
          json: jsonOutput,
        });

      case "watch":
        return await runWatch({
          project,
          agent,
          interval: getStringFlag(parsed.flags, "interval"),
          once: getBooleanFlag(parsed.flags, "once"),
          json: jsonOutput,
        });

      case "whoami":
        return runWhoami({ agent, json: jsonOutput });

      case "doctor":
        return runDoctor({
          project,
          report: getBooleanFlag(parsed.flags, "report"),
          json: jsonOutput,
        });

      case "uninstall":
        return await runUninstall({
          project,
          yes: getBooleanFlag(parsed.flags, "yes"),
          deleteData: getBooleanFlag(parsed.flags, "delete-data"),
          keepData: getBooleanFlag(parsed.flags, "keep-data"),
          json: jsonOutput,
        });

      case "hook":
        return runHook({
          tool: parsed.positionals[1],
          event: getStringFlag(parsed.flags, "event"),
          project,
          stdinText: readStdinIfPiped(),
          json: jsonOutput,
        });

      case "mcp":
        return await runMcp({
          project,
          agent,
        });

      default:
        throw new OneConnectError(
          "UNKNOWN_COMMAND",
          `Unknown command "${command}". Run "oneconnect --help" for usage.`,
        );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = err instanceof OneConnectError ? err.code : "UNEXPECTED_ERROR";
    if (jsonOutput) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, error: { code, message } }, null, 2)}\n`,
      );
    } else {
      process.stderr.write(`Error [${code}]: ${message}\n`);
    }
    return 1;
  }
}

function isEntrypoint(): boolean {
  if (typeof process === "undefined" || !process.argv[1]) return false;
  try {
    const selfPath = fs.realpathSync(fileURLToPath(import.meta.url));
    const argPath = fs.realpathSync(process.argv[1]);
    return selfPath === argPath;
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  main().then((code) => {
    process.exitCode = code;
  });
}
