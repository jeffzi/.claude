import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";

/** `runVitest` removes or dates this path and `isCoverageCurrent` stats it: they must agree. */
const COVERAGE_REPORT = join("coverage", "coverage-final.json");

/**
 * The project-root files whose change changes the report: the Vitest config, and the npm files
 * that decide which dependency versions Vitest loads. `npm ci` rewrites
 * `node_modules/.package-lock.json`, so a reinstall counts even when `package-lock.json` did not
 * change.
 */
const ROOT_INPUTS = [
  "vitest.config.ts",
  "package.json",
  "package-lock.json",
  join("node_modules", ".package-lock.json"),
];

function isSourceFile(name: string): boolean {
  return (name.endsWith(".ts") && !name.endsWith(".d.ts")) || name.endsWith(".json");
}

/**
 * @param dir - Root to walk.
 * @param isInput - Whether a regular file, given its name, counts as an input.
 * @returns `dir`, every directory below it, and every regular file `isInput` accepts; directories
 * count because deleting or renaming a file only bumps its directory's mtime.
 */
function listInputs(dir: string, isInput: (name: string) => boolean): string[] {
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isDirectory() || (entry.isFile() && isInput(entry.name)))
    .map((entry) => join(entry.parentPath, entry.name));
  return [dir, ...entries];
}

/**
 * Decide whether `task check` can reuse the coverage report rather than rerun Vitest.
 *
 * The report's inputs are:
 *
 * - `src/`, with every directory and every `.ts` and `.json` file below it, declaration files
 *   excluded.
 * - `tests/`, with every directory and every file below it, because a test can read any fixture.
 * - The {@link ROOT_INPUTS} that exist.
 *
 * A directory counts, so deleting or renaming a file under it makes the report stale too.
 *
 * @param projectRoot - Directory holding `src/` and `coverage/`.
 * @returns Whether the report exists and no input is newer than it.
 * @throws Error from the filesystem when `src/` is missing or an input cannot be read.
 */
export function isCoverageCurrent(projectRoot: string): boolean {
  const coverage = statSync(join(projectRoot, COVERAGE_REPORT), { throwIfNoEntry: false });
  if (coverage === undefined) {
    return false;
  }
  const testsDir = join(projectRoot, "tests");
  const inputs = [
    ...listInputs(join(projectRoot, "src"), isSourceFile),
    ...(existsSync(testsDir) ? listInputs(testsDir, () => true) : []),
    ...ROOT_INPUTS.map((file) => join(projectRoot, file)).filter((path) => existsSync(path)),
  ];
  return inputs.every((path) => statSync(path).mtimeMs <= coverage.mtimeMs);
}

/**
 * Run Vitest for `task test` and the quality step of `task check`: the whole suite with coverage
 * when `args` is empty, otherwise `args` alone without coverage.
 *
 * Vitest writes the report even when a coverage threshold then fails it, so a failed coverage run
 * removes the report and the next `task check` reruns Vitest and fails too. A passing coverage run
 * dates its report to when the run started, so a file saved while Vitest ran counts as newer than
 * the report.
 *
 * @param projectRoot - Directory holding `coverage/`, where Vitest runs.
 * @param args - The arguments `task test` passes after `--`.
 * @param vitest - Runs Vitest with the given arguments and returns its exit status.
 * @returns Vitest's exit status.
 * @throws Error from the filesystem when removing or dating the report fails.
 */
export function runVitest(
  projectRoot: string,
  args: readonly string[],
  vitest: (vitestArgs: readonly string[]) => number,
): number {
  const withCoverage = args.length === 0;
  const runStart = new Date();
  const status = vitest(withCoverage ? ["run", "--coverage"] : ["run", ...args]);
  if (!withCoverage) {
    return status;
  }
  const report = join(projectRoot, COVERAGE_REPORT);
  if (status !== 0) {
    rmSync(report, { force: true });
  } else if (existsSync(report)) {
    utimesSync(report, runStart, runStart);
  }
  return status;
}

// Node runs Vitest's bin directly: `npx` is a `.cmd` file on Windows, which spawnSync starts only
// through a shell.
const VITEST_BIN = join("node_modules", "vitest", "vitest.mjs");

function spawnVitest(vitestArgs: readonly string[]): number {
  const result = spawnSync(process.execPath, [VITEST_BIN, ...vitestArgs], { stdio: "inherit" });
  if (result.error !== undefined) {
    throw result.error;
  }
  // A signal ends Vitest with no status.
  return result.status ?? 1;
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "current": {
      process.exitCode = isCoverageCurrent(process.cwd()) ? 0 : 1;
      break;
    }
    case "run": {
      process.exitCode = runVitest(process.cwd(), args, spawnVitest);
      break;
    }
    default: {
      process.stderr.write("usage: vitest-coverage.ts current | run [vitest arguments]\n");
      process.exitCode = 2;
    }
  }
}
