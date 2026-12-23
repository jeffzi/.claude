import { describe, expect, it } from "vitest";

import {
  judge,
  missingKeysOf,
  root,
  runLayout,
  useProjectRoot,
  writeProject,
} from "./layout-test-helpers.ts";
import type { Files } from "./layout-test-helpers.ts";

useProjectRoot();

const pkg = "packages/cdk/src";
const imports = (...specifiers: string[]): string =>
  specifiers.map((specifier) => `import "${specifier}";`).join("\n");
const fromPackage = (from: string, ...modules: string[]): string =>
  imports(...modules.map((module) => `${from}/${module}.js`));

// A CDK package whose modules form several overlapping first- and second-kind groups.
const packageFiles: Files = {
  [`${pkg}/check-iam.ts`]: fromPackage(
    ".",
    "github-roles",
    "workflow-roles",
    "parse-or-throw",
    "spawn",
    "stack-template",
    "utils",
  ),
  [`${pkg}/workflow-roles.ts`]: fromPackage(".", "github-roles", "parse-or-throw", "utils"),
  [`${pkg}/policy-size.ts`]: fromPackage(".", "managed-policies", "utils"),
  [`${pkg}/simulate-boundary.ts`]: fromPackage(".", "managed-policies", "stack-template", "utils"),
  [`${pkg}/managed-policies.ts`]: fromPackage(".", "parse-or-throw", "stack-template"),
  [`${pkg}/retained-bucket.ts`]: fromPackage(".", "checkov-skips"),
  [`${pkg}/cli.ts`]: [
    'export async function run() {\n  await import("./check-iam.js");\n  await import("./policy-size.js");\n}',
    fromPackage(".", "spawn", "utils"),
  ].join("\n"),
  [`${pkg}/checkov-skips.ts`]: "export const k = 1;",
  [`${pkg}/github-roles.ts`]: "export const g = 1;",
  [`${pkg}/parse-or-throw.ts`]: "export const p = 1;",
  [`${pkg}/spawn.ts`]: "export const s = 1;",
  [`${pkg}/stack-template.ts`]: "export const t = 1;",
  [`${pkg}/utils.ts`]: "export const u = 1;",
  "bin/stack.ts": fromPackage(`../${pkg}`, "github-roles", "retained-bucket"),
  "src/tool.ts": fromPackage(
    `../${pkg}`,
    "utils",
    "spawn",
    "parse-or-throw",
    "stack-template",
    "simulate-boundary",
  ),
};
const packageRoots = ["src", "bin", pkg];

// `simulate` and `spawn` are hubs only `src/` and `src/sub/` import; `simulate` imports the
// `policy`/`managed` cluster in `lib/`, `spawn` imports nothing.
const hubEntry: Files = {
  "lib/cli.ts": 'import { p } from "./policy.js";',
  "lib/policy.ts": 'import { m } from "./managed.js";\nexport const p = m;',
  "lib/simulate.ts": 'import { m } from "./managed.js";\nexport const s = m;',
  "lib/managed.ts": "export const m = 1;",
  "lib/spawn.ts": "export const w = 1;",
  "src/a.ts": 'import { s } from "../lib/simulate.js";\nimport { w } from "../lib/spawn.js";',
  "src/sub/b.ts":
    'import { s } from "../../lib/simulate.js";\nimport { w } from "../../lib/spawn.js";',
};

interface Groups {
  missing: string[];
  proposed: string[];
}

/** Runs the layout script on `files`; each list holds that kind's lines, prefix dropped, sorted. */
function groupsOf(files: Files, srcRoots: string[] = ["src"]): Groups {
  writeProject(files);
  const result = runLayout([root, ...srcRoots.flatMap((src) => ["--src", src])]);
  expect(result.status).toBe(0);
  const lines = result.stdout.split("\n");
  const linesOf = (kind: string): string[] =>
    lines
      .filter((line) => line.startsWith(`${kind} `))
      .map((line) => line.slice(kind.length + 1))
      .toSorted();
  return { missing: linesOf("missing"), proposed: linesOf("proposed") };
}

/** The `<kind> <members>` key of each line. */
function keysOf(lines: string[]): string[] {
  return lines.map((line) => line.split(" ").slice(0, 2).join(" "));
}

/** The members of each line, flattened. */
function membersOf(lines: string[]): string[] {
  return lines.flatMap((line) => line.split(" ")[1]?.split(",") ?? []);
}

describe("layout", () => {
  describe("when a group qualifies for a directory but has none", () => {
    // `a` and `shared` are each imported from two directories, so both are left out as hubs.
    // `a` imports the `b`/`c` cluster and nothing else in `src/` imports it, so it joins;
    // `shared` is imported from `src/` by `a`, which is not a member, so it does not.
    const firstKindGroup: Files = {
      "src/a.ts":
        'import { b } from "./b.js";\nimport { s } from "./shared.js";\nexport const a = b + s;',
      "src/b.ts": 'import { c } from "./c.js";\nexport const b = c;',
      "src/c.ts": 'import { s } from "./shared.js";\nexport const c = s;',
      "src/shared.ts": "export const s = 1;",
      "src/x/m.ts": 'import { a } from "../a.js";\nimport { s } from "../shared.js";',
      "src/y/n.ts": 'import { a } from "../a.js";\nimport { s } from "../shared.js";',
    };

    it("lists a cluster that imports itself more than the rest as the first kind", () => {
      const report = judge(firstKindGroup);

      expect(report.missing.get("first src/a.ts,src/b.ts,src/c.ts")).toStrictEqual({
        members: "3",
        among: "2",
        out: "0",
        "only-members": "2",
        consumers: "src/x/m.ts,src/y/n.ts",
      });
    });

    // Alone, `f` and `g` are each imported by the hub `h`, so neither is imported by the other
    // members only; with `h` joined, both are.
    it("counts the members only the others import after the hubs join", () => {
      const report = judge({
        ...firstKindGroup,
        "src/h.ts":
          'import { f } from "./f.js";\nimport { g } from "./g.js";\nexport const h = f + g;',
        "src/f.ts": 'import { g } from "./g.js";\nexport const f = g;',
        "src/g.ts": "export const g = 1;",
        "src/x/m.ts":
          'import { a } from "../a.js";\nimport { s } from "../shared.js";\nimport { h } from "../h.js";',
        "src/y/n.ts":
          'import { a } from "../a.js";\nimport { s } from "../shared.js";\nimport { h } from "../h.js";',
      });

      expect(missingKeysOf(report, "first")).toStrictEqual([
        "first src/a.ts,src/b.ts,src/c.ts",
        "first src/f.ts,src/g.ts,src/h.ts",
      ]);
    });

    it("leaves out a cluster none of whose members only the others import", () => {
      const report = judge({
        "src/f.ts": 'import { g } from "./g.js";\nexport const f = g;',
        "src/g.ts": "export const g = 1;",
        "src/u.ts":
          'import { f } from "./f.js";\nimport { g } from "./g.js";\nexport const u = f + g;',
      });

      expect(missingKeysOf(report, "first")).toStrictEqual([]);
    });

    it("finds clusters apart from hubs and unimported modules, then lets in a hub only its members import", () => {
      const report = judge(packageFiles, packageRoots);

      expect(missingKeysOf(report, "first")).toStrictEqual([
        `first ${pkg}/check-iam.ts,${pkg}/github-roles.ts,${pkg}/workflow-roles.ts`,
        `first ${pkg}/checkov-skips.ts,${pkg}/retained-bucket.ts`,
        `first ${pkg}/managed-policies.ts,${pkg}/policy-size.ts,${pkg}/simulate-boundary.ts`,
      ]);
    });

    it("lets into a cluster a hub that imports a member and nothing else in its directory imports", () => {
      const report = judge(hubEntry, ["src", "lib"]);

      expect(missingKeysOf(report, "first")).toStrictEqual([
        "first lib/managed.ts,lib/policy.ts,lib/simulate.ts",
      ]);
    });

    it("keeps out of a cluster a hub another module of its directory imports", () => {
      const report = judge(
        {
          ...hubEntry,
          "lib/cli.ts": 'import { p } from "./policy.js";\nimport { s } from "./simulate.js";',
        },
        ["src", "lib"],
      );

      expect(missingKeysOf(report, "first")).toStrictEqual([]);
    });

    it("lists the modules only one module imports as the second kind", () => {
      const report = judge({
        "src/p.ts": "export const p = 1;",
        "src/q.ts": "export const q = 1;",
        "src/main.ts": 'import { p } from "./p.js";\nimport { q } from "./q.js";',
      });

      expect(report.missing.get("second src/p.ts,src/q.ts")).toStrictEqual({
        consumer: "src/main.ts",
        members: "2",
        among: "0",
        out: "0",
        "only-members": "0",
        consumers: "src/main.ts",
      });
    });

    it("lists the modules only one directory imports as the second kind", () => {
      const report = judge({
        "src/p.ts": "export const p = 1;",
        "src/q.ts": "export const q = 1;",
        "src/app/one.ts": 'import { p } from "../p.js";',
        "src/app/two.ts": 'import { q } from "../q.js";',
        "src/app/sub/three.ts": 'import { p } from "../../p.js";',
      });

      expect(report.missing.get("second src/p.ts,src/q.ts")?.consumer).toBe("src/app/");
    });

    it("names the importing module rather than its directory as the consumer when both fit", () => {
      const report = judge({
        "src/p.ts": "export const p = 1;",
        "src/q.ts": "export const q = 1;",
        "src/app/a.ts": 'import { p } from "../p.js";\nimport { q } from "../q.js";',
      });

      expect(report.missing.get("second src/p.ts,src/q.ts")?.consumer).toBe("src/app/a.ts");
    });

    // `main` imports `p` and `q`; `p` imports `r`, which imports `t`.
    const closureGroup: Files = {
      "src/main.ts": 'import { p } from "./p.js";\nimport { q } from "./q.js";',
      "src/p.ts": 'import { r } from "./r.js";\nexport const p = r;',
      "src/q.ts": "export const q = 1;",
      "src/r.ts": 'import { t } from "./t.js";\nexport const r = t;',
      "src/t.ts": "export const t = 1;",
    };

    it("lists in a second-kind group the modules only the consumer and its members import", () => {
      const report = judge(closureGroup);

      expect(report.missing.get("second src/p.ts,src/q.ts,src/r.ts,src/t.ts")?.consumer).toBe(
        "src/main.ts",
      );
    });

    it("leaves out of a second-kind group a module a member and another module import", () => {
      const report = judge({
        ...closureGroup,
        "src/other.ts": 'import { r } from "./r.js";\nexport const o = r;',
      });

      expect(report.missing.get("second src/p.ts,src/q.ts")?.consumer).toBe("src/main.ts");
    });

    it("lists a second-kind group the consumer reaches through the one member it imports", () => {
      const report = judge({
        "src/main.ts": 'import { p } from "./p.js";',
        "src/p.ts": 'import { r } from "./r.js";\nexport const p = r;',
        "src/r.ts": "export const r = 1;",
      });

      expect(report.missing.get("first,second src/p.ts,src/r.ts")?.consumer).toBe("src/main.ts");
    });

    it("never lists modules already together in a directory that stands", () => {
      const report = judge({
        "src/parts/p.ts": "export const p = 1;",
        "src/parts/q.ts": "export const q = 1;",
        "src/main.ts": 'import { p } from "./parts/p.js";\nimport { q } from "./parts/q.js";',
        "src/r.ts": "export const r = 1;",
        "src/s.ts": "export const s = 1;",
        "src/tool.ts": 'import { r } from "./r.js";\nimport { s } from "./s.js";',
      });

      expect(report.missing.has("second src/r.ts,src/s.ts")).toBe(true);
      expect([...report.missing.keys()].filter((key) => key.includes("src/parts/"))).toStrictEqual(
        [],
      );
    });

    // `src/core` stands as the first kind; `c` is a member only `src/tool.ts` imports.
    const standingCore: Files = {
      "src/core/a.ts": 'import { b } from "./b.js";\nexport const a = b;',
      "src/core/b.ts": "export const b = 1;",
      "src/core/c.ts": "export const c = 1;",
      "src/main.ts": 'import { a } from "./core/a.js";',
      "src/r.ts": "export const r = 1;",
    };

    it("leaves members of a directory that stands out of a group", () => {
      const report = judge({
        ...standingCore,
        "src/s.ts": "export const s = 1;",
        "src/tool.ts":
          'import { r } from "./r.js";\nimport { s } from "./s.js";\nimport { c } from "./core/c.js";',
      });

      expect([...report.missing.keys()]).toStrictEqual(["second src/r.ts,src/s.ts"]);
    });

    it("does not list a group left with fewer than two members", () => {
      const report = judge({
        ...standingCore,
        "src/tool.ts": 'import { r } from "./r.js";\nimport { c } from "./core/c.js";',
      });

      expect([...report.missing.keys()]).toStrictEqual([]);
    });

    it("never groups modules from different directories", () => {
      const report = judge({
        "src/p.ts": "export const p = 1;",
        "src/misc/q.ts": "export const q = 1;",
        "src/misc/u.ts": "export const u = 1;",
        "src/main.ts": 'import { p } from "./p.js";\nimport { q } from "./misc/q.js";',
        "src/x/m.ts": 'import { u } from "../misc/u.js";',
        "src/y/n.ts": 'import { u } from "../misc/u.js";',
      });

      expect([...report.missing.keys()]).toStrictEqual([]);
    });
  });

  describe("when listed groups share modules", () => {
    // `main` imports `p`, `q` and `w`; `p` imports `r`, which imports `t`. `p`, `r` and `t` form
    // the first kind, and both second-kind groups (`main`'s and `p`'s) hold some of them.
    const sharedWithFirstKind: Files = {
      "src/main.ts":
        'import { p } from "./p.js";\nimport { q } from "./q.js";\nimport { w } from "./w.js";',
      "src/p.ts": 'import { r } from "./r.js";\nexport const p = r;',
      "src/q.ts": "export const q = 1;",
      "src/w.ts": "export const w = 1;",
      "src/r.ts": 'import { t } from "./t.js";\nexport const r = t;',
      "src/t.ts": "export const t = 1;",
    };

    it("proposes the first-kind group whole and the second-kind remainder judged again", () => {
      const groups = groupsOf(sharedWithFirstKind);

      expect(keysOf(groups.missing)).toStrictEqual([
        "first src/p.ts,src/r.ts,src/t.ts",
        "second src/p.ts,src/q.ts,src/r.ts,src/t.ts,src/w.ts",
        "second src/r.ts,src/t.ts",
      ]);
      expect(groups.proposed).toStrictEqual([
        "first src/p.ts,src/r.ts,src/t.ts members=3 among=2 out=0 only-members=2 consumers=src/main.ts",
        "second src/q.ts,src/w.ts consumer=src/main.ts members=2 among=0 out=0 only-members=0 consumers=src/main.ts",
      ]);
    });

    it("drops a second-kind remainder left with fewer than two members", () => {
      const groups = groupsOf(hubEntry, ["src", "lib"]);

      expect(keysOf(groups.missing)).toContain("second lib/simulate.ts,lib/spawn.ts");
      expect(keysOf(groups.proposed)).toStrictEqual([
        "first lib/managed.ts,lib/policy.ts,lib/simulate.ts",
      ]);
    });

    // `x` is imported by `simulate` alone, so once `simulate` leaves for the first-kind group,
    // `spawn` and `x` share no consumer and do not import each other.
    it("drops a second-kind remainder that no longer qualifies", () => {
      const groups = groupsOf(
        {
          ...hubEntry,
          "lib/simulate.ts":
            'import { m } from "./managed.js";\nimport { x } from "./x.js";\nexport const s = m + x;',
          "lib/x.ts": "export const x = 1;",
        },
        ["src", "lib"],
      );

      expect(keysOf(groups.missing)).toContain("second lib/simulate.ts,lib/spawn.ts,lib/x.ts");
      expect(keysOf(groups.proposed)).toStrictEqual([
        "first lib/managed.ts,lib/policy.ts,lib/simulate.ts",
      ]);
    });

    // `main`'s group holds `p`'s; `p`, `r` and `s` import `lib/z` more than one another.
    it("proposes only the larger of two nested second-kind groups", () => {
      const groups = groupsOf({
        "src/main.ts": 'import { p } from "./p.js";\nimport { q } from "./q.js";',
        "src/p.ts":
          'import { r } from "./r.js";\nimport { s } from "./s.js";\nimport { z } from "./lib/z.js";\nexport const p = r + s;',
        "src/q.ts": "export const q = 1;",
        "src/r.ts": 'import { z } from "./lib/z.js";\nexport const r = z;',
        "src/s.ts": 'import { z } from "./lib/z.js";\nexport const s = z;',
        "src/lib/z.ts": "export const z = 1;",
      });

      expect(keysOf(groups.missing)).toContain("second src/r.ts,src/s.ts");
      expect(keysOf(groups.proposed)).toStrictEqual(["second src/p.ts,src/q.ts,src/r.ts,src/s.ts"]);
    });

    it("never proposes a module twice", () => {
      const groups = groupsOf(packageFiles, packageRoots);

      expect(new Set(membersOf(groups.missing)).size).toBeLessThan(
        membersOf(groups.missing).length,
      );
      expect(groups.proposed).not.toStrictEqual([]);
      expect(new Set(membersOf(groups.proposed)).size).toBe(membersOf(groups.proposed).length);
    });
  });

  it("never counts tests or test helpers as importers or members", () => {
    const report = judge({
      "src/parts/p.ts": "export const p = 1;",
      "src/parts/q.ts": "export const q = 1;",
      "src/parts/p.test.ts": 'import { p } from "./p.js";',
      "src/other/x.spec.ts": 'import { q } from "../parts/q.js";',
      "src/test/helper.ts": 'import { p } from "../parts/p.js";',
      "src/tests/fixture.ts": 'import { q } from "../parts/q.js";',
      "src/main.ts": 'import { p } from "./parts/p.js";\nimport { q } from "./parts/q.js";',
    });

    expect(report.dirs.get("src/parts")?.members).toBe("2");
    expect(report.dirs.get("src/parts")?.consumers).toBe("src/main.ts");
  });

  it("never counts a .tsx test as an importer", () => {
    const report = judge({
      "src/parts/p.tsx": "export const p = 1;",
      "src/other/x.test.tsx": 'import { p } from "../parts/p.js";',
      "src/main.ts": 'import { p } from "./parts/p.js";',
    });

    expect(report.dirs.get("src/parts")?.consumers).toBe("src/main.ts");
  });
});
