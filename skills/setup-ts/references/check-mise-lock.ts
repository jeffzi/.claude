import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { parse } from "smol-toml";

const LOCKFILE = "mise.lock";
const PLATFORMS = ["macos-arm64", "linux-x64", "windows-x64"] as const;

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): boolean {
  return typeof value === "string" && value.length > 0;
}

function isLocked(asset: unknown): boolean {
  return isTable(asset) && isNonEmptyString(asset["url"]) && isNonEmptyString(asset["checksum"]);
}

interface LockedEntry {
  version: string;
  table: Record<string, unknown>;
}

function readEntries(tool: string, entries: unknown): LockedEntry[] {
  if (!Array.isArray(entries) || !entries.every(isTable)) {
    throw new Error(`${LOCKFILE}: tools."${tool}" must be an array of tables`);
  }
  return entries.map((table) => {
    const version = table["version"];
    if (typeof version !== "string") {
      throw new Error(`${LOCKFILE}: an entry of tools."${tool}" has no string version`);
    }
    return { version, table };
  });
}

function hasUvLock(uv: unknown): boolean {
  return isTable(uv) && isNonEmptyString(uv["digest"]);
}

function entryGaps(tool: string, { version, table }: LockedEntry): string[] {
  const backend = table["backend"];
  if (typeof backend === "string" && backend.startsWith("pypi:")) {
    return hasUvLock(table["uv"]) ? [] : [`${tool}@${version} without a uv lockfile`];
  }
  return PLATFORMS.filter((platform) => !isLocked(table[`platforms.${platform}`])).map(
    (platform) => `${tool}@${version} on ${platform}`,
  );
}

/**
 * Fail when `mise.lock` holds an entry that `mise install --locked` could not verify.
 *
 * A tool from a release download needs a url and a checksum on every platform in `PLATFORMS`. A
 * tool from the pypi backend has no per-platform download: uv installs it from the lockfile its
 * entry's `uv` table records, so it needs that table's `digest` instead.
 *
 * @param text - Contents of `mise.lock`.
 * @throws Error naming each gap as `tool@version on platform` or `tool@version without a uv
 * lockfile`, in lockfile order, or the malformed part.
 */
export function checkMiseLock(text: string): void {
  const lock = parse(text);
  const tools: unknown = lock["tools"];
  if (!isTable(tools)) {
    throw new Error(`${LOCKFILE} has no tools table`);
  }

  const gaps: string[] = [];
  for (const [tool, entries] of Object.entries(tools)) {
    for (const entry of readEntries(tool, entries)) {
      gaps.push(...entryGaps(tool, entry));
    }
  }

  if (gaps.length > 0) {
    throw new Error(`${LOCKFILE} cannot verify ${gaps.join(", ")}`);
  }
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  existsSync(entry) &&
  realpathSync(entry) === fileURLToPath(import.meta.url)
) {
  checkMiseLock(readFileSync(LOCKFILE, "utf8"));
}
