/** Fixtures for the layout script's tests: a temporary project, a run of the script, its parsed report. */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect } from "vitest";

const SCRIPT = path.join(import.meta.dirname, "layout.ts");

export interface CliResult {
  status: number;
  stdout: string;
  stderr: string;
}

/** The `key=value` fields of a report line, plus its `verdict` when it has one. */
export interface Fields {
  verdict?: string;
  consumer?: string;
  consumers?: string;
  members?: string;
  among?: string;
  out?: string;
  users?: string;
  [field: string]: string | undefined;
}

export interface Report {
  dirs: Map<string, Fields>;
  missing: Map<string, Fields>;
  pkgs: Map<string, Fields>;
  layouts: Map<string, Fields>;
  unresolved: string[];
}

export type Files = Record<string, string>;

/** The temporary project directory of the running test; set by `useProjectRoot`. */
export let root = "";

/** Gives every test of the calling file a fresh temporary project directory as `root`. */
export function useProjectRoot(): void {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "layout-test-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
}

// Writes each file, keyed by its path relative to the project root.
export function writeProject(files: Files): void {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

export function runLayout(args: string[], env: NodeJS.ProcessEnv = process.env): CliResult {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    encoding: "utf8",
    env,
  });
  if (result.error !== undefined) {
    throw result.error;
  }
  return {
    status: result.status ?? -1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function parsePairs(pairs: string[], fields: Fields = {}): Fields {
  for (const pair of pairs) {
    const eq = pair.indexOf("=");
    fields[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return fields;
}

// Parses `dir <path> <verdict> key=value...`, `layout <name> <verdict> key=value...`,
// `missing <kind> <member,...> key=value...`, `pkg <path> key=value... <verdict...> key=value...`
// and `unresolved <importer> <specifier>` lines. Missing groups are keyed `<kind> <member,...>`;
// a package's verdict is its words that are not pairs, joined by a space.
export function parseReport(stdout: string): Report {
  const dirs = new Map<string, Fields>();
  const missing = new Map<string, Fields>();
  const pkgs = new Map<string, Fields>();
  const layouts = new Map<string, Fields>();
  const unresolved: string[] = [];
  for (const line of stdout.split("\n")) {
    const [kind, ...rest] = line.split(" ");
    if (kind === "dir" || kind === "layout") {
      const [name, verdict, ...pairs] = rest;
      (kind === "dir" ? dirs : layouts).set(
        name ?? "",
        parsePairs(pairs, { verdict: verdict ?? "" }),
      );
    } else if (kind === "missing") {
      const [groupKind, members, ...pairs] = rest;
      missing.set(`${groupKind ?? ""} ${members ?? ""}`, parsePairs(pairs));
    } else if (kind === "pkg") {
      const [name, ...words] = rest;
      const verdict = words.filter((word) => !word.includes("=")).join(" ");
      pkgs.set(
        name ?? "",
        parsePairs(
          words.filter((word) => word.includes("=")),
          { verdict },
        ),
      );
    } else if (kind === "unresolved") {
      unresolved.push(rest.join(" "));
    }
  }
  return { dirs, missing, pkgs, layouts, unresolved };
}

export function judge(files: Files, srcRoots: string[] = ["src"]): Report {
  writeProject(files);
  const result = runLayout([root, ...srcRoots.flatMap((src) => ["--src", src])]);
  expect(result).toMatchObject({ status: 0 });
  return parseReport(result.stdout);
}

/** The keys of the missing groups of one kind (`first` or `second`), sorted. */
// The missing groups of one kind, as `<kind> <members>`, whatever other kind they also meet.
export function missingKeysOf(report: Report, kind: string): string[] {
  return [...report.missing.keys()]
    .map((key) => key.split(" "))
    .filter(([kinds = ""]) => kinds.split(",").includes(kind))
    .map(([, members = ""]) => `${kind} ${members}`)
    .toSorted();
}

// Writes the project and the layout file beside it, then runs the script with `--layout`.
export function runWithLayout(files: Files, layout: string, srcRoot = "src"): CliResult {
  writeProject({ ...files, "layout.json": layout });
  return runLayout([root, "--src", srcRoot, "--layout", path.join(root, "layout.json")]);
}
