import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  judge,
  parseReport,
  root,
  runLayout,
  runWithLayout,
  useProjectRoot,
  writeProject,
} from "./layout-test-helpers.ts";
import type { CliResult, Files } from "./layout-test-helpers.ts";

useProjectRoot();

describe("layout", () => {
  describe("reading a Go module", () => {
    const goMod = "module example.com/app\n\ngo 1.22\n";
    // A Go source file of package `name` importing each path for its side effects.
    const goFile = (name: string, ...imports: string[]): string =>
      [`package ${name}`, ...imports.map((imported) => `import _ "${imported}"`)].join("\n\n") +
      "\n";
    // `internal/cli` imports the `p` and `q` packages under `internal/parts`; `cmd/app` runs it.
    const nestedParts: Files = {
      "go.mod": goMod,
      "internal/parts/p/p.go": goFile("p"),
      "internal/parts/q/q.go": goFile("q"),
      "internal/cli/cli.go": goFile(
        "cli",
        "example.com/app/internal/parts/p",
        "example.com/app/internal/parts/q",
      ),
      "cmd/app/main.go": goFile("main", "example.com/app/internal/cli"),
    };
    // The same packages side by side at the module root.
    const flatParts: Files = {
      "go.mod": goMod,
      "p/p.go": goFile("p"),
      "q/q.go": goFile("q"),
      "cli/cli.go": goFile("cli", "example.com/app/p", "example.com/app/q"),
      "cmd/app/main.go": goFile("main", "example.com/app/cli"),
    };

    it("judges a directory of packages by the packages that import them", () => {
      const report = judge(nestedParts, ["."]);

      expect(report.dirs.get("internal/parts")).toStrictEqual({
        verdict: "second",
        consumer: "internal/cli",
        members: "2",
        among: "0",
        out: "0",
        "only-members": "0",
        consumers: "internal/cli",
      });
    });

    it("never counts a main package as a user or a member", () => {
      const report = judge(
        {
          ...nestedParts,
          "internal/parts/demo/main.go": goFile("main", "example.com/app/internal/parts/p"),
          "cmd/tool/main.go": goFile("main", "example.com/app/internal/parts/q"),
        },
        ["."],
      );

      expect([
        report.dirs.get("internal/parts")?.members,
        report.dirs.get("internal/parts")?.consumers,
      ]).toStrictEqual(["2", "internal/cli"]);
    });

    it("never counts test files as users", () => {
      const report = judge(
        {
          ...nestedParts,
          "internal/other/other.go": goFile("other"),
          "internal/other/other_test.go": goFile("other", "example.com/app/internal/parts/q"),
          "internal/parts/p/p_test.go": goFile("p_test", "example.com/app/internal/parts/q"),
        },
        ["."],
      );

      expect(report.dirs.get("internal/parts")?.consumers).toBe("internal/cli");
    });

    it("ignores imports of packages outside the module", () => {
      const report = judge(
        {
          ...nestedParts,
          "go.mod": `${goMod}\nrequire example.com/dep v0.0.0\n\nreplace example.com/dep => ./dep\n`,
          "dep/go.mod": "module example.com/dep\n\ngo 1.22\n",
          "dep/dep.go": goFile("dep"),
          "internal/cli/cli.go": goFile(
            "cli",
            "fmt",
            "example.com/dep",
            "example.com/app/internal/parts/p",
            "example.com/app/internal/parts/q",
          ),
        },
        ["."],
      );

      expect([
        report.dirs.has("dep"),
        report.dirs.get("internal/parts")?.consumers,
        report.unresolved,
      ]).toStrictEqual([false, "internal/cli", []]);
    });

    // Package `lib` sits in its own directory beside its subpackage `lib/sub`, and `x` (in the
    // parent directory) and `y/sub` import it, so two directories share it.
    it("judges a directory holding a package its parent directory imports as the first kind", () => {
      const report = judge(
        {
          "go.mod": goMod,
          "lib/lib.go": goFile("lib", "example.com/app/lib/sub"),
          "lib/sub/sub.go": goFile("sub"),
          "x/x.go": goFile("x", "example.com/app/lib"),
          "y/sub/sub.go": goFile("sub", "example.com/app/lib"),
        },
        ["."],
      );

      expect(report.dirs.get("lib")?.verdict).toBe("first,second");
    });

    it("lists packages only one package imports as a missing group of the second kind", () => {
      const report = judge(flatParts, ["."]);

      expect(report.missing.get("second p,q")?.consumer).toBe("cli");
    });

    it("judges a proposed layout that groups packages", () => {
      const result = runWithLayout(flatParts, JSON.stringify({ parts: ["p", "q"] }), ".");

      expect(result).toMatchObject({ status: 0 });
      expect(parseReport(result.stdout).layouts.get("parts")?.consumer).toBe("cli");
    });

    // Only `pkg/b/c` and `pkg/b/d` import `pkg/b` and `pkg/y`; `pkg/x` and `pkg/w` import those.
    it("judges a proposed group of packages whose importers sit under its directory as the second kind", () => {
      const result = runWithLayout(
        {
          "go.mod": goMod,
          "pkg/b/b.go": goFile("b"),
          "pkg/y/y.go": goFile("y"),
          "pkg/b/c/c.go": goFile("c", "example.com/app/pkg/b"),
          "pkg/b/d/d.go": goFile("d", "example.com/app/pkg/y"),
          "pkg/x/x.go": goFile("x", "example.com/app/pkg/b/c"),
          "pkg/w/w.go": goFile("w", "example.com/app/pkg/b/d"),
        },
        JSON.stringify({ b: ["pkg/b", "pkg/y"] }),
        "pkg",
      );

      expect(result).toMatchObject({ status: 0 });
      const b = parseReport(result.stdout).layouts.get("b");
      expect([b?.verdict, b?.consumer]).toStrictEqual(["second", "pkg/b/"]);
    });

    describe("when a directory holds one package and no subpackages", () => {
      it("stands a package that no package imports", () => {
        const report = judge(nestedParts, ["."]);

        expect([
          report.pkgs.get("internal/cli")?.verdict,
          report.pkgs.get("internal/cli")?.users,
        ]).toStrictEqual(["stands", "0"]);
      });

      it("names the one package that imports it instead of a directory verdict", () => {
        const report = judge(nestedParts, ["."]);

        expect([
          report.dirs.has("internal/parts/p"),
          report.pkgs.get("internal/parts/p"),
        ]).toStrictEqual([
          false,
          { verdict: "one-user internal/cli", users: "1", consumers: "internal/cli" },
        ]);
      });

      it("stands a package that two packages import", () => {
        const report = judge(
          {
            "go.mod": goMod,
            "lib/lib.go": goFile("lib"),
            "a/a.go": goFile("a", "example.com/app/lib"),
            "b/b.go": goFile("b", "example.com/app/lib"),
          },
          ["."],
        );

        expect(report.pkgs.get("lib")).toStrictEqual({
          verdict: "stands",
          users: "2",
          consumers: "a,b",
        });
      });

      it("homes a package in the user every other user imports", () => {
        const report = judge(
          {
            "go.mod": goMod,
            "lib/lib.go": goFile("lib"),
            "a/a.go": goFile("a", "example.com/app/lib"),
            "b/b.go": goFile("b", "example.com/app/lib", "example.com/app/a"),
          },
          ["."],
        );

        expect(report.pkgs.get("lib")).toStrictEqual({
          verdict: "home a",
          users: "2",
          consumers: "a,b",
        });
      });
    });

    it("stops with no report when go is not on PATH", () => {
      writeProject(nestedParts);

      const result = runLayout([root, "--src", "."], { ...process.env, PATH: "/usr/bin:/bin" });

      expect(result.status).not.toBe(0);
      expect(result.stdout).toBe("");
    });

    it("stops with the toolchain's error when go cannot list the packages", () => {
      writeProject({ ...nestedParts, "go.mod": "modul example.com/app\n" });

      const result = runLayout([root, "--src", "."]);

      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/unknown directive: modul/);
    });
  });

  describe("when given a proposed layout", () => {
    const flatParts: Files = {
      "src/p.ts": "export const p = 1;",
      "src/q.ts": "export const q = 1;",
      "src/main.ts": 'import { p } from "./p.js";\nimport { q } from "./q.js";',
    };

    it("judges each proposed group as if its modules sat in their own directory", () => {
      const result = runWithLayout(flatParts, JSON.stringify({ parts: ["src/p.ts", "src/q.ts"] }));

      expect(result).toMatchObject({ status: 0 });
      expect(parseReport(result.stdout).layouts.get("parts")).toStrictEqual({
        verdict: "second",
        consumer: "src/main.ts",
        members: "2",
        among: "0",
        out: "0",
        "only-members": "0",
        consumers: "src/main.ts",
      });
    });

    // The proposed directory `src/lib/parts` sits inside `src/lib`, where both importers live.
    it("folds a proposed group whose importers share the directory its members already sit in", () => {
      const result = runWithLayout(
        {
          "src/lib/p.ts": "export const p = 1;",
          "src/lib/q.ts": "export const q = 1;",
          "src/lib/one.ts": 'import { p } from "./p.js";',
          "src/lib/two.ts": 'import { q } from "./q.js";',
        },
        JSON.stringify({ parts: ["src/lib/p.ts", "src/lib/q.ts"] }),
      );

      expect(result).toMatchObject({ status: 0 });
      const parts = parseReport(result.stdout).layouts.get("parts");
      expect([parts?.verdict, parts?.consumer]).toStrictEqual(["fold", undefined]);
    });

    // The proposed directory `src/b` already holds both importers, in `src/b/c` and `src/b/d`.
    it("stands as the second kind with its own directory as the consumer when every importer sits under it", () => {
      const result = runWithLayout(
        {
          "src/p.ts": "export const p = 1;",
          "src/q.ts": "export const q = 1;",
          "src/b/c/one.ts": 'import { p } from "../../p.js";',
          "src/b/d/two.ts": 'import { q } from "../../q.js";',
        },
        JSON.stringify({ b: ["src/p.ts", "src/q.ts"] }),
      );

      expect(result).toMatchObject({ status: 0 });
      const b = parseReport(result.stdout).layouts.get("b");
      expect([b?.verdict, b?.consumer]).toStrictEqual(["second", "src/b/"]);
    });

    describe("when a proposed group holds a module two other directories import", () => {
      // `src/hub.ts` is imported by `src/x` and `src/y`, and by members `a` and `b`.
      const hubFiles: Files = {
        "src/a.ts": 'import { b } from "./b.js";\nimport { h } from "./hub.js";',
        "src/b.ts": 'import { c } from "./c.js";\nimport { h } from "./hub.js";',
        "src/c.ts": "export const c = 1;",
        "src/hub.ts": "export const h = 1;",
        "src/x/m.ts": 'import { a } from "../a.js";\nimport { h } from "../hub.js";',
        "src/y/n.ts": 'import { h } from "../hub.js";',
      };
      const hubGroup = JSON.stringify({ g: ["src/a.ts", "src/b.ts", "src/c.ts", "src/hub.ts"] });

      it("folds when a module of the members' directory outside the group imports it", () => {
        const result = runWithLayout(
          { ...hubFiles, "src/other.ts": 'import { h } from "./hub.js";' },
          hubGroup,
        );

        expect(result).toMatchObject({ status: 0 });
        expect(parseReport(result.stdout).layouts.get("g")?.verdict).toBe("fold");
      });

      it("stands as the first kind when every module of the members' directory importing it is a member", () => {
        const result = runWithLayout(hubFiles, hubGroup);

        expect(result).toMatchObject({ status: 0 });
        expect(parseReport(result.stdout).layouts.get("g")?.verdict).toBe("first");
      });
    });

    describe("when a proposed group holds a module that loose modules of its own directory import", () => {
      // `src/hub.ts` is imported by members `a` and `b`, and from `src` by modules outside the group.
      const looseFiles: Files = {
        "src/a.ts": 'import { b } from "./b.js";\nimport { h } from "./hub.js";',
        "src/b.ts": 'import { c } from "./c.js";\nimport { h } from "./hub.js";',
        "src/c.ts": "export const c = 1;",
        "src/hub.ts": "export const h = 1;",
        "src/one.ts": 'import { h } from "./hub.js";',
        "src/x/m.ts": 'import { a } from "../a.js";',
      };
      const looseGroup = JSON.stringify({ g: ["src/a.ts", "src/b.ts", "src/c.ts", "src/hub.ts"] });

      it("folds when two of them import it", () => {
        const result = runWithLayout(
          { ...looseFiles, "src/two.ts": 'import { h } from "./hub.js";' },
          looseGroup,
        );

        expect(result).toMatchObject({ status: 0 });
        expect(parseReport(result.stdout).layouts.get("g")?.verdict).toBe("fold");
      });

      it("stands as the first kind when only one of them imports it", () => {
        const result = runWithLayout(looseFiles, looseGroup);

        expect(result).toMatchObject({ status: 0 });
        expect(parseReport(result.stdout).layouts.get("g")?.verdict).toBe("first");
      });
    });

    describe("when a proposed group pulls a module two other directories import out of its own directory", () => {
      // `src/lib/hub.ts` is imported by `src/x` and `src/y`, and by members `a` and `b` in `src/core`.
      const pulledHubFiles: Files = {
        "src/core/a.ts": 'import { b } from "./b.js";\nimport { h } from "../lib/hub.js";',
        "src/core/b.ts": 'import { c } from "./c.js";\nimport { h } from "../lib/hub.js";',
        "src/core/c.ts": "export const c = 1;",
        "src/lib/hub.ts": "export const h = 1;",
        "src/x/m.ts": 'import { a } from "../core/a.js";\nimport { h } from "../lib/hub.js";',
        "src/y/n.ts": 'import { h } from "../lib/hub.js";',
      };
      const pulledHubGroup = JSON.stringify({
        g: ["src/core/a.ts", "src/core/b.ts", "src/core/c.ts", "src/lib/hub.ts"],
      });

      it("folds when a module staying in that directory imports it", () => {
        const result = runWithLayout(
          { ...pulledHubFiles, "src/lib/other.ts": 'import { h } from "./hub.js";' },
          pulledHubGroup,
        );

        expect(result).toMatchObject({ status: 0 });
        expect(parseReport(result.stdout).layouts.get("g")?.verdict).toBe("fold");
      });

      it("stands as the first kind when no module staying in that directory imports it", () => {
        const result = runWithLayout(pulledHubFiles, pulledHubGroup);

        expect(result).toMatchObject({ status: 0 });
        expect(parseReport(result.stdout).layouts.get("g")?.verdict).toBe("first");
      });
    });

    describe("when a proposed group meets a layout group", () => {
      // `src/p.ts` and `src/q.ts` form the proposed group `second src/p.ts,src/q.ts`.
      const proposedFiles: Files = {
        ...flatParts,
        "src/r.ts": "export const r = 1;",
        "src/other.ts": 'import { r } from "./r.js";',
      };

      it("swallows a proposed group it holds whole beside a module outside it", () => {
        const result = runWithLayout(
          proposedFiles,
          JSON.stringify({ g: ["src/p.ts", "src/q.ts", "src/main.ts", "src/r.ts"] }),
        );

        expect(result).toMatchObject({ status: 0 });
        expect(parseReport(result.stdout).layouts.get("g")).toStrictEqual({
          verdict: "swallows",
          consumer: "src/other.ts",
          members: "4",
          among: "2",
          out: "0",
          "only-members": "2",
          consumers: "src/other.ts",
          swallowed: "src/p.ts,src/q.ts",
        });
      });

      it("keeps its kind when it equals the proposed group", () => {
        const result = runWithLayout(
          proposedFiles,
          JSON.stringify({ g: ["src/p.ts", "src/q.ts"] }),
        );

        expect(result).toMatchObject({ status: 0 });
        expect(parseReport(result.stdout).layouts.get("g")?.verdict).toBe("second");
      });

      it("keeps its kind when it holds only part of the proposed group", () => {
        const result = runWithLayout(
          proposedFiles,
          JSON.stringify({ g: ["src/p.ts", "src/r.ts"] }),
        );

        expect(result).toMatchObject({ status: 0 });
        expect(parseReport(result.stdout).layouts.get("g")?.verdict).toBe("fold");
      });

      // `src/x` and `src/y` import `src/main.ts`, which also imports two modules `src/other.ts`
      // shares, so `p`, `q` and `main` never meet the first kind.
      it("judges the proposed group joined by its consumer module by the rules, not as swallowed", () => {
        const result = runWithLayout(
          {
            ...proposedFiles,
            "src/main.ts": [
              'import { p } from "./p.js";',
              'import { q } from "./q.js";',
              'import { s1 } from "./s1.js";',
              'import { s2 } from "./s2.js";',
            ].join("\n"),
            "src/s1.ts": "export const s1 = 1;",
            "src/s2.ts": "export const s2 = 1;",
            "src/other.ts": 'import { s1 } from "./s1.js";\nimport { s2 } from "./s2.js";',
            "src/x/m.ts": 'import { p } from "../main.js";',
            "src/y/n.ts": 'import { p } from "../main.js";',
          },
          JSON.stringify({ g: ["src/p.ts", "src/q.ts", "src/main.ts"] }),
        );

        expect(result).toMatchObject({ status: 0 });
        const g = parseReport(result.stdout).layouts.get("g");
        expect([g?.verdict, g?.consumer]).toStrictEqual(["second", "src/main.ts"]);
      });
    });

    const invalidLayouts: { name: string; layout: Record<string, string[]>; offending: string }[] =
      [
        {
          name: "a path that names no module",
          layout: { parts: ["src/p.ts", "src/gone.ts"] },
          offending: "src/gone.ts",
        },
        {
          name: "a module listed in two groups",
          layout: { one: ["src/p.ts", "src/q.ts"], two: ["src/q.ts", "src/main.ts"] },
          offending: "src/q.ts",
        },
      ];

    for (const invalidLayout of invalidLayouts) {
      it(`exits 2 naming ${invalidLayout.name}`, () => {
        const result = runWithLayout(flatParts, JSON.stringify(invalidLayout.layout));

        expect(result.status).toBe(2);
        expect(result.stderr.includes(invalidLayout.offending)).toBe(true);
      });
    }

    const badFiles: { name: string; layout: string | undefined }[] = [
      { name: "an unreadable layout file", layout: undefined },
      { name: "a layout file that is not JSON", layout: "{ parts: " },
      {
        name: "a layout file that does not map names to module paths",
        layout: JSON.stringify(["src/p.ts"]),
      },
    ];

    for (const badFile of badFiles) {
      it(`exits 2 naming ${badFile.name}`, () => {
        writeProject(
          badFile.layout === undefined
            ? flatParts
            : { ...flatParts, "layout.json": badFile.layout },
        );
        const layoutPath = path.join(root, "layout.json");

        const result = runLayout([root, "--src", "src", "--layout", layoutPath]);

        expect(result.status).toBe(2);
        expect(result.stderr.includes(layoutPath)).toBe(true);
      });
    }
  });

  describe("when a source file cannot be read", () => {
    it("exits 2 naming the file", () => {
      writeProject({ "src/lib/target.ts": "export const t = 1;" });
      const unreadable = path.join(root, "src/lib/target.ts");
      fs.chmodSync(unreadable, 0o000);

      const result = runLayout([root, "--src", "src"]);

      expect(result.status).toBe(2);
      expect(result.stderr).toMatch(/src\/lib\/target\.ts/);
    });
  });

  describe("when a directory under a source root cannot be read", () => {
    it("exits 2 naming the directory", () => {
      writeProject({
        "src/locked/target.ts": "export const t = 1;",
        "src/main.ts": "export const m = 1;",
      });
      const locked = path.join(root, "src/locked");
      fs.chmodSync(locked, 0o000);

      let result: CliResult;
      try {
        result = runLayout([root, "--src", "src"]);
      } finally {
        fs.chmodSync(locked, 0o755);
      }

      expect(result.status).toBe(2);
      expect(result.stderr).toMatch(/src\/locked/);
    });
  });

  describe("when stdout is a pipe", () => {
    // Each missing import adds one `unresolved` line, so 3,000 of them make a report of about
    // 190 KB, well past the 64 KB a pipe buffers.
    const manyMissingImports = Array.from(
      { length: 3000 },
      (_, index) => `import "./missing-module-with-a-long-name-${index}.ts";`,
    ).join("\n");

    it("delivers a report larger than the pipe buffer whole", () => {
      writeProject({ "src/a/x.ts": manyMissingImports });

      const result = runLayout([root, "--src", "src"]);

      expect(result.status).toBe(0);
      expect(parseReport(result.stdout).unresolved).toHaveLength(3000);
    });
  });

  const usageCases: { name: string; args: () => string[] }[] = [
    { name: "no project root is given", args: () => [] },
    { name: "no source root is given", args: () => [root] },
  ];

  for (const usageCase of usageCases) {
    describe(`when ${usageCase.name}`, () => {
      it("exits 2 with a message on stderr and no report", () => {
        const result = runLayout(usageCase.args());

        expect(result.status).toBe(2);
        expect(result.stderr.trim()).not.toBe("");
        expect(result.stdout).toBe("");
      });
    });
  }
});
