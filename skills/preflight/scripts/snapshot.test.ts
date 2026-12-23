import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.join(import.meta.dirname, "snapshot.ts");

interface CliResult {
  status: number;
  stdout: string;
  stderr: string;
}

let root: string;
let repo: string;
let snapDir: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "snapshot-test-"));
  repo = path.join(root, "repo");
  // Nested under a non-existent parent: `save` must create the whole chain.
  snapDir = path.join(root, "scratch", "preflight-snap-1");
  fs.mkdirSync(repo, { recursive: true });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function runCli(args: string[]): CliResult {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: repo,
    encoding: "utf8",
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

function write(relative: string, contents: string): void {
  const target = path.join(repo, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

function read(relative: string): string {
  return fs.readFileSync(path.join(repo, relative), "utf8");
}

function exists(relative: string): boolean {
  return fs.existsSync(path.join(repo, relative));
}

function saveFiles(files: Record<string, string>): CliResult {
  for (const [relative, contents] of Object.entries(files)) {
    write(relative, contents);
  }
  return runCli(["save", snapDir, ...Object.keys(files)]);
}

function tarEntries(): string[] {
  const listing = spawnSync("tar", ["tf", path.join(snapDir, "files.tar")], {
    encoding: "utf8",
  });
  if (listing.error !== undefined) {
    throw listing.error;
  }
  expect(listing).toMatchObject({ status: 0 });
  return listing.stdout
    .split("\n")
    .filter((line) => line !== "")
    .toSorted();
}

function manifest(): unknown {
  return JSON.parse(fs.readFileSync(path.join(snapDir, "manifest.json"), "utf8"));
}

function singleLine(output: string): string {
  const trimmed = output.trim();
  expect(trimmed).not.toBe("");
  expect(trimmed).not.toContain("\n");
  return trimmed;
}

describe("snapshot save", () => {
  it("writes a snapshot of the named files", () => {
    const result = saveFiles({ "a.txt": "A", "sub/b.txt": "B" });

    expect(result).toMatchObject({ status: 0 });
    expect(manifest()).toStrictEqual(["a.txt", "sub/b.txt"]);
    expect(tarEntries()).toStrictEqual(["a.txt", "sub/b.txt"]);
    expect(singleLine(result.stdout)).toMatch(/saved\D*2\D+files/i);
  });

  describe("when a named file is missing", () => {
    it("fails without writing a partial snapshot", () => {
      write("a.txt", "A");

      const result = runCli(["save", snapDir, "a.txt", "missing.txt"]);

      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/missing\.txt/);
      expect(fs.existsSync(path.join(snapDir, "files.tar"))).toBe(false);
      expect(fs.existsSync(path.join(snapDir, "manifest.json"))).toBe(false);
    });
  });
});

describe("snapshot restore", () => {
  it("overwrites current contents with the snapshotted versions", () => {
    saveFiles({ "a.txt": "A", "sub/b.txt": "B" });
    write("a.txt", "edited A");
    write("sub/b.txt", "edited B");

    const result = runCli(["restore", snapDir]);

    expect(result).toMatchObject({ status: 0 });
    expect(read("a.txt")).toBe("A");
    expect(read("sub/b.txt")).toBe("B");
    expect(singleLine(result.stdout)).toMatch(/restored\D*2/i);
  });

  const brokenSnapshots = [
    {
      name: "the snapshot directory does not exist",
      prepare: (): void => {},
      stderrPattern: /preflight-snap-1/,
    },
    {
      name: "the snapshot directory has no archive",
      prepare: (): void => {
        fs.mkdirSync(snapDir, { recursive: true });
      },
      stderrPattern: /files\.tar/,
    },
  ];

  for (const snapshotCase of brokenSnapshots) {
    describe(`when ${snapshotCase.name}`, () => {
      it("fails with a message on stderr", () => {
        snapshotCase.prepare();

        const result = runCli(["restore", snapDir]);

        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(snapshotCase.stderrPattern);
      });
    });
  }

  describe("with --edited", () => {
    it("returns the tree to its snapshotted state", () => {
      saveFiles({ "a.txt": "A" });
      write("a.txt", "edited A");
      write("created.txt", "new");

      const result = runCli(["restore", snapDir, "--edited", "a.txt", "created.txt"]);

      expect(result).toMatchObject({ status: 0 });
      expect(read("a.txt")).toBe("A");
      expect(exists("created.txt")).toBe(false);
      expect(singleLine(result.stdout)).toMatch(/restored\D*1\D+deleted\D*1/i);
    });
  });

  describe("with --only", () => {
    it("restores only the files listed", () => {
      saveFiles({ "a.txt": "A", "b.txt": "B" });
      write("a.txt", "edited A");
      write("b.txt", "edited B");

      const result = runCli(["restore", snapDir, "--only", "a.txt"]);

      expect(result).toMatchObject({ status: 0 });
      expect(read("a.txt")).toBe("A");
      expect(read("b.txt")).toBe("edited B");
    });

    describe("when no files are listed", () => {
      it("fails instead of silently restoring nothing", () => {
        saveFiles({ "a.txt": "A" });
        write("a.txt", "edited A");

        const result = runCli(["restore", snapDir, "--only"]);

        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/--only/);
        expect(result.stderr).toMatch(/at least one file/i);
        expect(read("a.txt")).toBe("edited A");
      });
    });

    describe("when --edited is also given", () => {
      it("deletes only the listed created files", () => {
        saveFiles({ "a.txt": "A" });
        write("created-listed.txt", "new");
        write("created-other.txt", "new");

        const result = runCli([
          "restore",
          snapDir,
          "--only",
          "created-listed.txt",
          "--edited",
          "created-listed.txt",
          "created-other.txt",
        ]);

        expect(result).toMatchObject({ status: 0 });
        expect(exists("created-listed.txt")).toBe(false);
        expect(exists("created-other.txt")).toBe(true);
      });
    });

    const unrecoverableCases: { name: string; editedArgs: string[] }[] = [
      { name: "no --edited is given", editedArgs: [] },
      { name: "--edited does not list it", editedArgs: ["--edited", "a.txt"] },
    ];

    for (const unrecoverableCase of unrecoverableCases) {
      describe(`when a listed file is absent from the manifest and ${unrecoverableCase.name}`, () => {
        it("fails without restoring the other listed files", () => {
          saveFiles({ "a.txt": "A" });
          write("a.txt", "edited A");

          const result = runCli([
            "restore",
            snapDir,
            "--only",
            "a.txt",
            "unknown.txt",
            ...unrecoverableCase.editedArgs,
          ]);

          expect(result.status).toBe(1);
          expect(result.stderr).toMatch(/unknown\.txt/);
          expect(read("a.txt")).toBe("edited A");
          expect(exists("unknown.txt")).toBe(false);
        });
      });
    }
  });
});
