import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { GitChangedFile, GitState } from "../types.js";

function runGit(args: string[], cwd: string): { ok: boolean; stdout: string } {
  try {
    const stdout = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout };
  } catch {
    return { ok: false, stdout: "" };
  }
}

/**
 * Normalizes a file path to a project-relative POSIX path (forward slashes, no leading "./").
 */
export function normalizeRelPath(filePath: string, projectDir: string): string {
  const trimmed = filePath.trim();
  if (!trimmed) return "";
  const resolved = path.isAbsolute(trimmed)
    ? path.relative(projectDir, trimmed)
    : trimmed;
  return resolved
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+/g, "/");
}

/**
 * Canonicalizes a path for matching across Windows case-insensitivity and slashes.
 */
export function pathKey(relPath: string): string {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

/**
 * Resolves the project root (nearest git top-level, or fallback to startDir).
 */
export function findProjectRoot(startDir: string = process.cwd()): string {
  const abs = path.resolve(startDir);
  if (!fs.existsSync(abs)) {
    return abs;
  }
  const top = runGit(["rev-parse", "--show-toplevel"], abs);
  if (top.ok && top.stdout.trim()) {
    return path.resolve(top.stdout.trim());
  }
  return abs;
}

interface NumstatEntry {
  insertions: number | null;
  deletions: number | null;
}

function parseNumstatZ(output: string): Map<string, NumstatEntry> {
  const map = new Map<string, NumstatEntry>();
  if (!output) return map;

  const tokens = output.split("\0");
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (!token) {
      i += 1;
      continue;
    }
    const parts = token.split("\t");
    if (parts.length < 3) {
      i += 1;
      continue;
    }
    const ins = parts[0] === "-" ? null : Number.parseInt(parts[0], 10);
    const del = parts[1] === "-" ? null : Number.parseInt(parts[1], 10);
    let filePath = parts.slice(2).join("\t");
    // In `git diff --numstat -z`, renames emit an empty path after second tab followed by old\0new\0
    if (filePath === "" && i + 2 < tokens.length) {
      filePath = tokens[i + 2];
      i += 3;
    } else {
      i += 1;
    }
    const norm = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
    const key = pathKey(norm);
    const prev = map.get(key);
    if (prev) {
      map.set(key, {
        insertions:
          prev.insertions !== null || ins !== null
            ? (prev.insertions ?? 0) + (ins ?? 0)
            : null,
        deletions:
          prev.deletions !== null || del !== null
            ? (prev.deletions ?? 0) + (del ?? 0)
            : null,
      });
    } else {
      map.set(key, {
        insertions: Number.isNaN(ins as number) ? null : ins,
        deletions: Number.isNaN(del as number) ? null : del,
      });
    }
  }
  return map;
}

function mergeNumstats(
  a: Map<string, NumstatEntry>,
  b: Map<string, NumstatEntry>,
): Map<string, NumstatEntry> {
  const merged = new Map(a);
  for (const [key, val] of b.entries()) {
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, val);
    } else {
      merged.set(key, {
        insertions:
          prev.insertions !== null || val.insertions !== null
            ? (prev.insertions ?? 0) + (val.insertions ?? 0)
            : null,
        deletions:
          prev.deletions !== null || val.deletions !== null
            ? (prev.deletions ?? 0) + (val.deletions ?? 0)
            : null,
      });
    }
  }
  return merged;
}

/**
 * Collects read-only git status, diff stats, and recent commits safely,
 * handling non-git folders and zero-commit repositories cleanly.
 */
export function collectGitState(projectDir: string): GitState {
  const inside = runGit(["rev-parse", "--is-inside-work-tree"], projectDir);
  if (!inside.ok || inside.stdout.trim() !== "true") {
    return {
      isGitRepo: false,
      branch: null,
      changedFiles: [],
      recentCommits: [],
    };
  }

  let branch: string | null = null;
  const sym = runGit(["symbolic-ref", "--short", "HEAD"], projectDir);
  if (sym.ok && sym.stdout.trim()) {
    branch = sym.stdout.trim();
  } else {
    const rev = runGit(["rev-parse", "--short", "HEAD"], projectDir);
    branch = rev.ok && rev.stdout.trim() ? rev.stdout.trim() : "(no commits yet)";
  }

  const statusRes = runGit(["status", "--porcelain=v1", "-z", "-uall"], projectDir);
  const unstagedDiff = parseNumstatZ(
    runGit(["diff", "--numstat", "-z"], projectDir).stdout,
  );
  const stagedDiff = parseNumstatZ(
    runGit(["diff", "--cached", "--numstat", "-z"], projectDir).stdout,
  );
  const stats = mergeNumstats(unstagedDiff, stagedDiff);

  const changedFiles: GitChangedFile[] = [];
  if (statusRes.ok && statusRes.stdout) {
    const entries = statusRes.stdout.split("\0");
    let i = 0;
    while (i < entries.length) {
      const entry = entries[i];
      if (!entry || entry.length < 4) {
        i += 1;
        continue;
      }
      const x = entry[0];
      const y = entry[1];
      const rel = entry.slice(3).replace(/\\/g, "/").replace(/^\.\//, "");
      // For renames/copies in -z mode, the next token is the original path
      if (x === "R" || x === "C" || y === "R" || y === "C") {
        i += 2;
      } else {
        i += 1;
      }
      if (rel === ".oneconnect" || rel.startsWith(".oneconnect/")) {
        continue;
      }
      const untracked = x === "?" && y === "?";
      const staged = !untracked && x !== " ";
      const unstaged = !untracked && y !== " ";
      const stat = stats.get(pathKey(rel));
      changedFiles.push({
        path: rel,
        status: `${x}${y}`.trim() || "M",
        staged,
        unstaged,
        untracked,
        insertions: stat ? stat.insertions : null,
        deletions: stat ? stat.deletions : null,
      });
    }
  }

  const logRes = runGit(["log", "-n", "5", "--oneline"], projectDir);
  const recentCommits =
    logRes.ok && logRes.stdout.trim()
      ? logRes.stdout
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
      : [];

  return {
    isGitRepo: true,
    branch,
    changedFiles,
    recentCommits,
  };
}
