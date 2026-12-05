import { OneConnectError } from "../types.js";

export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const BOOLEAN_FLAGS = new Set([
  "json",
  "list",
  "all",
  "none",
  "yes",
  "y",
  "help",
  "h",
  "version",
  "v",
  "gitignore",
  "no-gitignore",
  "delete-data",
  "keep-data",
  "once",
  "mcp",
  "report",
]);

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  let i = 0;
  while (i < argv.length) {
    const token = argv[i];
    if (token === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const val = token.slice(eqIdx + 1);
        flags[key] = val;
        i += 1;
        continue;
      }

      const key = token.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        if (key === "no-gitignore") {
          flags.gitignore = false;
        } else {
          flags[key] = true;
        }
        i += 1;
        continue;
      }

      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new OneConnectError(
          "MISSING_FLAG_VALUE",
          `Flag --${key} requires a value.`,
        );
      }
      flags[key] = next;
      i += 2;
      continue;
    }

    if (token.startsWith("-") && token.length === 2) {
      const short = token.slice(1);
      if (short === "y") flags.yes = true;
      else if (short === "h") flags.help = true;
      else if (short === "v") flags.version = true;
      else {
        throw new OneConnectError("UNKNOWN_FLAG", `Unknown short flag ${token}.`);
      }
      i += 1;
      continue;
    }

    positionals.push(token);
    i += 1;
  }

  return { positionals, flags };
}

export function getStringFlag(
  flags: Record<string, string | boolean>,
  key: string,
): string | undefined {
  const v = flags[key];
  return typeof v === "string" ? v : undefined;
}

export function getBooleanFlag(
  flags: Record<string, string | boolean>,
  key: string,
): boolean | undefined {
  const v = flags[key];
  return typeof v === "boolean" ? v : undefined;
}
