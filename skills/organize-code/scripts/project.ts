/** The project model shared by every reader: paths, file reading, the import graph. */

import fs from "node:fs";
import path from "node:path";

const SKIPPED_DIRS: ReadonlySet<string> = new Set(["node_modules", "test", "tests"]);

export interface Alias {
  prefix: string;
  suffix: string;
  wildcard: boolean;
  targets: string[];
}

export interface Project {
  root: string;
  /** Absolute paths of the source roots, where absolute Python imports resolve. */
  srcRoots: string[];
  aliases: Alias[];
  workspaces: Map<string, string>;
}

export interface Import {
  specifier: string;
  resolution: Resolution;
}

/** `asset`: an existing non-code file (JSON, CSS), neither an import edge nor unresolved. */
export type Resolution =
  | { kind: "file"; file: string }
  | { kind: "asset" }
  | { kind: "unresolved" }
  | { kind: "external" };

/** Each imported module with the modules that import it, all project-relative. */
export type ImportersOf = Map<string, Set<string>>;

/** What every verdict is computed from; all paths project-relative. */
export interface ImportGraph {
  modules: string[];
  /** The directories to judge. */
  dirs: string[];
  importersOf: ImportersOf;
  /** `<importer> <specifier>` for each import that looks like a project path but names no module. */
  unresolved: Set<string>;
}

/**
 * Writes `message` to stderr and ends the process with exit code 2.
 *
 * @param message - The error to report.
 * @returns Never: the process ends.
 */
export function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

/**
 * The message of a caught value.
 *
 * @param error - The value a `catch` received.
 * @returns Its `message` when it is an `Error`, else its string form.
 */
export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Reads a UTF-8 text file.
 *
 * @param file - The path to read.
 * @returns The file's content.
 * @throws Exits 2 when the file cannot be read.
 */
export function readText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    return fail(`cannot read ${file}: ${reason(error)}`);
  }
}

/**
 * Reads and parses a JSON file.
 *
 * @param file - The path to read.
 * @returns The parsed value, unvalidated.
 * @throws Exits 2 when the file cannot be read or is not valid JSON.
 */
export function readJson(file: string): unknown {
  return parseJsonText(file, readText(file));
}

/** Parses the JSON `text` read from `file`, exiting 2 naming `file` when it is not valid. */
function parseJsonText(file: string, text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch (error) {
    return fail(`cannot parse ${file}: ${reason(error)}`);
  }
}

/**
 * The end of the JSON string literal opening at `start`.
 *
 * @param text - The JSON text.
 * @param start - The offset of the opening `"`.
 * @returns The offset just past the closing `"`, or the text's length when it never closes.
 */
function jsonStringEnd(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length && text[i] !== '"') {
    i += text[i] === "\\" ? 2 : 1;
  }
  return Math.min(i + 1, text.length);
}

/**
 * The end of the comment opening at `start`, if one opens there.
 *
 * @param text - The JSON text.
 * @param start - The offset to look at, outside any string.
 * @returns The offset just past the comment (its line's end for `//`), or `start` when no comment
 *   opens there.
 */
function jsonCommentEnd(text: string, start: number): number {
  if (text.startsWith("//", start)) {
    const newline = text.indexOf("\n", start);
    return newline === -1 ? text.length : newline;
  }
  if (text.startsWith("/*", start)) {
    const close = text.indexOf("*/", start + 2);
    return close === -1 ? text.length : close + 2;
  }
  return start;
}

/**
 * Whether the comma at `comma` is the last in its object or array: only whitespace and comments
 * stand between it and the closing bracket.
 *
 * @param text - The JSON text.
 * @param comma - The offset of a `,` outside any string.
 * @returns Whether the comma trails.
 */
function isTrailingComma(text: string, comma: number): boolean {
  let i = comma + 1;
  while (i < text.length) {
    const commentEnd = jsonCommentEnd(text, i);
    if (commentEnd !== i) {
      i = commentEnd;
    } else if (/\s/.test(text[i] ?? "")) {
      i += 1;
    } else {
      return text[i] === "}" || text[i] === "]";
    }
  }
  return false;
}

/**
 * Plain JSON from JSON with comments and trailing commas, the dialect tsc reads `tsconfig.json`
 * in. Comment markers inside strings stay text.
 *
 * @param text - The JSON-with-comments text.
 * @returns The text with every comment replaced by one space and every trailing comma dropped;
 *   its offsets no longer match the original.
 */
function stripJsonComments(text: string): string {
  let plain = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i] ?? "";
    if (char === '"') {
      const end = jsonStringEnd(text, i);
      plain += text.slice(i, end);
      i = end;
      continue;
    }
    const commentEnd = jsonCommentEnd(text, i);
    if (commentEnd !== i) {
      plain += " ";
      i = commentEnd;
      continue;
    }
    if (char !== "," || !isTrailingComma(text, i)) {
      plain += char;
    }
    i += 1;
  }
  return plain;
}

/**
 * Reads and parses a JSON file that may hold comments and trailing commas, as `tsconfig.json`
 * may.
 *
 * @param file - The path to read.
 * @returns The parsed value, unvalidated.
 * @throws Exits 2 when the file cannot be read or is not valid JSON with comments.
 */
export function readJsonWithComments(file: string): unknown {
  return parseJsonText(file, stripJsonComments(readText(file)));
}

/**
 * Whether `value` is a plain object, neither `null` nor an array.
 *
 * @param value - The value to check.
 * @returns Whether `value` can be read as a string-keyed record.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Whether `file` exists and is a regular file.
 *
 * @param file - The path to check.
 * @returns `false` when nothing exists at `file` or it is not a file.
 */
export function isFile(file: string): boolean {
  return fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
}

/**
 * Whether `dir` exists and is a directory.
 *
 * @param dir - The path to check.
 * @returns `false` when nothing exists at `dir` or it is not a directory.
 */
export function isDirectory(dir: string): boolean {
  return fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

/**
 * Project-relative path with forward slashes, the form every report line uses.
 *
 * @param root - The project root.
 * @param absolute - The absolute path to convert.
 * @returns `absolute` relative to `root`, with `/` separators.
 */
export function toRelative(root: string, absolute: string): string {
  return path.relative(root, absolute).split(path.sep).join("/");
}

function isTestFile(name: string): boolean {
  return (
    /\.(?:test|spec)\.tsx?$/.test(name) ||
    (name.startsWith("test_") && name.endsWith(".py")) ||
    name.endsWith("_test.py") ||
    name === "conftest.py"
  );
}

function isModuleFile(name: string): boolean {
  const typescript = name.endsWith(".tsx") || (name.endsWith(".ts") && !name.endsWith(".d.ts"));
  return (typescript || name.endsWith(".py")) && !isTestFile(name);
}

/**
 * Whether `file` counts as an importer. A package's `__init__.py` and `__main__.py` are modules
 * but never importers.
 *
 * @param file - The module path.
 * @returns `false` for `__init__.py` and `__main__.py`, else `true`.
 */
export function isImporter(file: string): boolean {
  const name = path.basename(file);
  return name !== "__init__.py" && name !== "__main__.py";
}

/**
 * Lists the entries of a directory.
 *
 * @param dir - The directory to list.
 * @returns Its entries, with their file types.
 * @throws Exits 2 when the directory cannot be read.
 */
export function listEntries(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    return fail(`cannot read ${dir}: ${reason(error)}`);
  }
}

/**
 * Collects the module files and every directory below `dir` (not `dir` itself), skipping
 * `node_modules`, `test`, `tests` and hidden directories.
 *
 * @param dir - The absolute directory to walk.
 * @param modules - Receives the absolute path of each module file found.
 * @param dirs - Receives the absolute path of each directory found.
 * @throws Exits 2 when a directory cannot be read.
 */
export function walk(dir: string, modules: string[], dirs: string[]): void {
  for (const entry of listEntries(dir)) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIPPED_DIRS.has(entry.name) || entry.name.startsWith(".")) {
        continue;
      }
      dirs.push(full);
      walk(full, modules, dirs);
    } else if (entry.isFile() && isModuleFile(entry.name)) {
      modules.push(full);
    }
  }
}

/**
 * Records that `importer` imports `target`.
 *
 * @param importersOf - The graph to add the edge to, updated in place.
 * @param target - The imported module.
 * @param importer - The importing module.
 */
export function addImport(importersOf: ImportersOf, target: string, importer: string): void {
  const importers = importersOf.get(target) ?? new Set<string>();
  importers.add(importer);
  importersOf.set(target, importers);
}

/**
 * Whether `value` is an array of strings.
 *
 * @param value - The value to check.
 * @returns Whether every element of `value` is a string.
 */
export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

/**
 * Whether `file` sits below directory `dir`; every path sits below the root `""`.
 *
 * @param file - The project-relative path to check.
 * @param dir - The project-relative directory.
 * @returns Whether `file` is strictly inside `dir`.
 */
export function isUnder(file: string, dir: string): boolean {
  return dir === "" || file.startsWith(`${dir}/`);
}

/**
 * Whether `module` belongs to directory `dir`: it sits below it, or is the Go package that is
 * `dir`.
 *
 * @param module - The project-relative module path.
 * @param dir - The project-relative directory.
 * @returns Whether `module` equals `dir` or sits below it.
 */
export function isWithin(module: string, dir: string): boolean {
  return module === dir || isUnder(module, dir);
}

/**
 * The directory holding `file`.
 *
 * @param file - A project-relative path.
 * @returns The path up to its last `/`, or `""` for a path at the root.
 */
export function parentDir(file: string): string {
  const slash = file.lastIndexOf("/");
  return slash === -1 ? "" : file.slice(0, slash);
}

/**
 * The deepest directory holding every one of `files`.
 *
 * @param files - Project-relative paths.
 * @returns The longest shared prefix of their parent directories, or `""` when there is none or
 *   `files` is empty.
 */
export function commonDir(files: string[]): string {
  const [first, ...rest] = files.map((file) => parentDir(file).split("/"));
  if (first === undefined) {
    return "";
  }
  let length = first.length;
  for (const parts of rest) {
    let shared = 0;
    while (shared < length && parts[shared] === first[shared]) {
      shared += 1;
    }
    length = shared;
  }
  return first.slice(0, length).join("/");
}

/**
 * `text` with every character but newlines replaced by a space, so offsets and line numbers
 * still match the original.
 *
 * @param text - The text to blank.
 * @returns A string of the same length and line layout.
 */
export function blank(text: string): string {
  return text.replace(/[^\n]/g, " ");
}
