import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { isCoverageCurrent, runVitest } from "../scripts/vitest-coverage.js";

const COVERAGE_MTIME = 1_700_000_000;
const OLDER = COVERAGE_MTIME - 100;
const NEWER = COVERAGE_MTIME + 100;
const REPORT = join("coverage", "coverage-final.json");

const projects: string[] = [];

afterEach(() => {
  for (const dir of projects.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Writes a file, creating parent directories, and sets its mtime (seconds). */
function writeFileWithMtime(path: string, content: string, mtime: number): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  utimesSync(path, mtime, mtime);
}

/**
 * Builds a throwaway project with the given files (relative path → mtime in seconds) and an
 * optional coverage report. Directories default to OLDER; `directories` creates and overrides them.
 */
function createProject(
  files: Record<string, number>,
  coverageMtime?: number,
  directories: Record<string, number> = {},
): string {
  const dir = mkdtempSync(join(tmpdir(), "vitest-coverage-"));
  projects.push(dir);
  for (const [path, mtime] of Object.entries(files)) {
    writeFileWithMtime(join(dir, path), "", mtime);
  }
  for (const path of Object.keys(directories)) {
    mkdirSync(join(dir, path), { recursive: true });
  }
  if (coverageMtime !== undefined) {
    writeFileWithMtime(join(dir, REPORT), "{}", coverageMtime);
  }
  // Last, because writing a child bumps its directory's mtime.
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) {
      const path = join(entry.parentPath, entry.name);
      const mtime = directories[relative(dir, path)] ?? OLDER;
      utimesSync(path, mtime, mtime);
    }
  }
  return dir;
}

describe("isCoverageCurrent", () => {
  describe("when no coverage report exists", () => {
    it("returns false", () => {
      const dir = createProject({ "src/world.ts": OLDER });

      expect(isCoverageCurrent(dir)).toBe(false);
    });
  });

  describe("when no input is newer than the coverage report", () => {
    it("returns true", () => {
      const dir = createProject(
        {
          "src/world.ts": OLDER,
          "src/entity/spawn.ts": OLDER,
          "src/query.ts": COVERAGE_MTIME,
          "tests/entity/spawn.test.ts": OLDER,
          "tests/query.test.ts": COVERAGE_MTIME,
          "vitest.config.ts": OLDER,
          "package-lock.json": OLDER,
        },
        COVERAGE_MTIME,
        { tests: COVERAGE_MTIME },
      );

      expect(isCoverageCurrent(dir)).toBe(true);
    });
  });

  describe("when an input is newer than the coverage report", () => {
    it.each([
      "src/entity/spawn.ts",
      "src/items.json",
      "tests/entity/spawn.test.ts",
      "tests/fixtures/level.txt",
      "vitest.config.ts",
      "package.json",
      "package-lock.json",
      "node_modules/.package-lock.json",
    ])("returns false for %s", (stale) => {
      const dir = createProject({ "src/world.ts": OLDER, [stale]: NEWER }, COVERAGE_MTIME);

      expect(isCoverageCurrent(dir)).toBe(false);
    });

    it.each(["src", "tests/entity"])("returns false for the directory %s", (stale) => {
      const dir = createProject(
        { "src/world.ts": OLDER, "tests/entity/spawn.test.ts": OLDER },
        COVERAGE_MTIME,
        { [stale]: NEWER },
      );

      expect(isCoverageCurrent(dir)).toBe(false);
    });
  });

  describe("when only files under src/ that are not inputs are newer", () => {
    it.each(["src/notes.md", "src/types.d.ts"])("ignores %s", (ignored) => {
      const dir = createProject({ "src/world.ts": OLDER, [ignored]: NEWER }, COVERAGE_MTIME);

      expect(isCoverageCurrent(dir)).toBe(true);
    });
  });

  describe("when reading an input fails", () => {
    it("propagates the filesystem error", () => {
      const dir = createProject({ "src/world.ts": OLDER, tests: OLDER }, COVERAGE_MTIME);

      expect(() => isCoverageCurrent(dir)).toThrow(expect.objectContaining({ code: "ENOTDIR" }));
    });

    it("propagates the error of a missing src directory", () => {
      const dir = createProject({}, COVERAGE_MTIME);

      expect(() => isCoverageCurrent(dir)).toThrow(expect.objectContaining({ code: "ENOENT" }));
    });
  });
});

describe("runVitest", () => {
  /** An hour from now, in seconds: when the fake Vitest dates the report it writes. */
  const LATER = Math.floor(Date.now() / 1000) + 3600;

  /** A Vitest stand-in that writes the report Vitest would, dated after the run, then exits. */
  function fakeVitest(dir: string, status: number): (args: readonly string[]) => number {
    return () => {
      writeFileWithMtime(join(dir, REPORT), "{}", LATER);
      return status;
    };
  }

  it.each([
    { args: [], expected: ["run", "--coverage"] },
    { args: ["tests/world.test.ts"], expected: ["run", "tests/world.test.ts"] },
  ])("runs Vitest with $expected when given $args", ({ args, expected }) => {
    const dir = createProject({ "src/world.ts": OLDER });
    const calls: (readonly string[])[] = [];

    runVitest(dir, args, (vitestArgs) => {
      calls.push(vitestArgs);
      return 0;
    });

    expect(calls).toStrictEqual([expected]);
  });

  describe("when the coverage run fails", () => {
    it("removes the report it wrote", () => {
      const dir = createProject({ "src/world.ts": OLDER });

      runVitest(dir, [], fakeVitest(dir, 1));

      expect(existsSync(join(dir, REPORT))).toBe(false);
    });
  });

  describe("when the coverage run passes", () => {
    it("dates the report to when the run started", () => {
      const dir = createProject({ "src/world.ts": OLDER });
      const before = Date.now();

      runVitest(dir, [], fakeVitest(dir, 0));

      const { mtimeMs } = statSync(join(dir, REPORT));
      expect(mtimeMs).toBeLessThan(LATER * 1000);
      expect(mtimeMs).toBeGreaterThanOrEqual(before - 1000);
    });
  });

  describe("when the run is given tests", () => {
    it("leaves the report as it was when the run fails", () => {
      const dir = createProject({ "src/world.ts": OLDER }, COVERAGE_MTIME);

      runVitest(dir, ["tests/world.test.ts"], () => 1);

      expect(statSync(join(dir, REPORT)).mtimeMs).toBe(COVERAGE_MTIME * 1000);
    });
  });
});
