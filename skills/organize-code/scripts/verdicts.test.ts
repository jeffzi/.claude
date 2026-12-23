import { describe, expect, it } from "vitest";

import { judge, useProjectRoot } from "./layout-test-helpers.ts";
import type { Files } from "./layout-test-helpers.ts";

useProjectRoot();

describe("layout", () => {
  describe("when members import one another more than the rest of the project", () => {
    it("stands as the first kind, leaving out modules two other directories import", () => {
      const report = judge({
        "src/core/a.ts": [
          'import { b } from "./b.js";',
          'import { s } from "../shared.js";',
          'import { l } from "../lone.js";',
        ].join("\n"),
        "src/core/b.ts": 'import { c } from "./c.js";\nexport const b = c;',
        "src/core/c.ts": "export const c = 1;",
        "src/shared.ts": "export const s = 1;",
        "src/lone.ts": "export const l = 1;",
        "src/x/m.ts": [
          'import { a } from "../core/a.js";',
          'import { s } from "../shared.js";',
          'import { l } from "../lone.js";',
        ].join("\n"),
        "src/y/n.ts": 'import { c } from "../core/c.js";\nimport { s } from "../shared.js";',
      });

      expect(report.dirs.get("src/core")).toStrictEqual({
        verdict: "first",
        members: "3",
        among: "2",
        out: "1",
        "only-members": "1",
        consumers: "src/x/m.ts,src/y/n.ts",
      });
    });

    it("folds when members import the rest of the project as often as one another", () => {
      const report = judge({
        "src/core/a.ts": 'import { b } from "./b.js";\nimport { l } from "../lone.js";',
        "src/core/b.ts": "export const b = 1;",
        "src/core/c.ts": 'import { b } from "./b.js";\nimport { k } from "../lone2.js";',
        "src/lone.ts": "export const l = 1;",
        "src/lone2.ts": "export const k = 1;",
        "src/x/m.ts": 'import { a } from "../core/a.js";',
        "src/y/n.ts": 'import { c } from "../core/c.js";',
      });

      expect([
        report.dirs.get("src/core")?.verdict,
        report.dirs.get("src/core")?.among,
        report.dirs.get("src/core")?.out,
      ]).toStrictEqual(["fold", "2", "2"]);
    });

    // `hub` stays in `src/core`, where every module is a member, so the parent's import keeps it in.
    it("stands as the first kind when a member two other directories import is also imported from the parent directory", () => {
      const report = judge({
        "src/core/a.ts": 'import { b } from "./b.js";\nimport { h } from "./hub.js";',
        "src/core/b.ts": 'import { c } from "./c.js";\nimport { h } from "./hub.js";',
        "src/core/c.ts": "export const c = 1;",
        "src/core/hub.ts": "export const h = 1;",
        "src/other.ts": 'import { h } from "./core/hub.js";',
        "src/x/m.ts": 'import { a } from "../core/a.js";\nimport { h } from "../core/hub.js";',
        "src/y/n.ts": 'import { h } from "../core/hub.js";',
      });

      expect(report.dirs.get("src/core")?.verdict).toBe("first");
    });
  });

  describe("when one consumer imports the group", () => {
    it("stands as the second kind when the consumer is one module", () => {
      const report = judge({
        "src/parts/p.ts": "export const p = 1;",
        "src/parts/q.ts": "export const q = 1;",
        "src/main.ts": 'import { p } from "./parts/p.js";\nimport { q } from "./parts/q.js";',
      });

      expect(report.dirs.get("src/parts")).toStrictEqual({
        verdict: "second",
        consumer: "src/main.ts",
        members: "2",
        among: "0",
        out: "0",
        "only-members": "0",
        consumers: "src/main.ts",
      });
    });

    it("stands as the second kind when the consumer is a directory with everything under it", () => {
      const report = judge({
        "src/parts/p.ts": "export const p = 1;",
        "src/parts/q.ts": "export const q = 1;",
        "src/app/one.ts": 'import { p } from "../parts/p.js";',
        "src/app/two.ts": 'import { q } from "../parts/q.js";',
        "src/app/sub/three.ts": 'import { p } from "../../parts/p.js";',
      });

      expect(report.dirs.get("src/parts")?.verdict).toBe("second");
      expect(report.dirs.get("src/parts")?.consumer).toBe("src/app/");
    });

    it("stands as the second kind when the consumer sits inside the group", () => {
      const report = judge({
        "src/cmd/entry.ts": [
          'import { run } from "./run.js";',
          'import { opts } from "./opts.js";',
          'import { l3 } from "../lib3.js";',
        ].join("\n"),
        "src/cmd/run.ts": 'import { l1 } from "../lib1.js";\nexport const run = l1;',
        "src/cmd/opts.ts": 'import { l2 } from "../lib2.js";\nexport const opts = l2;',
        "src/lib1.ts": "export const l1 = 1;",
        "src/lib2.ts": "export const l2 = 1;",
        "src/lib3.ts": "export const l3 = 1;",
        "src/x/m.ts": 'import { run } from "../cmd/entry.js";',
        "src/y/n.ts": 'import { run } from "../cmd/entry.js";',
      });

      expect(report.dirs.get("src/cmd")?.verdict).toBe("second");
      expect(report.dirs.get("src/cmd")?.consumer).toBe("src/cmd/entry.ts");
    });

    it("stands as both kinds when the group also meets the first", () => {
      const report = judge({
        "src/core/a.ts": 'import { b } from "./b.js";\nexport const a = b;',
        "src/core/b.ts": "export const b = 1;",
        "src/main.ts": 'import { a } from "./core/a.js";',
      });

      expect(report.dirs.get("src/core")?.verdict).toBe("first,second");
    });

    it("folds a directory that holds a single module", () => {
      const report = judge({
        "src/solo/only.ts": "export const only = 1;",
        "src/main.ts": 'import { only } from "./solo/only.js";',
      });

      expect(report.dirs.get("src/solo")?.verdict).toBe("fold");
    });
  });

  describe("when a directory holds no modules of its own", () => {
    const noModuleCases: { name: string; files: Files; dirs: string[] }[] = [
      {
        name: "only non-code files",
        files: { "src/assets/logo.svg": "<svg/>", "src/main.ts": "export const m = 1;" },
        dirs: [],
      },
      {
        name: "only a subdirectory",
        files: { "src/outer/inner/nginx.conf": "server {}", "src/main.ts": "export const m = 1;" },
        dirs: [],
      },
    ];

    for (const noModuleCase of noModuleCases) {
      it(`reports no verdict for a directory holding ${noModuleCase.name}`, () => {
        const report = judge(noModuleCase.files);

        expect([...report.dirs.keys()]).toStrictEqual(noModuleCase.dirs);
      });
    }
  });

  describe("when the group's importers lie under a directory that holds the group", () => {
    it("folds", () => {
      const report = judge({
        "src/misc/u.ts": "export const u = 1;",
        "src/misc/v.ts": "export const v = 1;",
        "src/main.ts": 'import { u } from "./misc/u.js";',
        "src/y/n.ts": 'import { v } from "../misc/v.js";',
      });

      expect(report.dirs.get("src/misc")?.verdict).toBe("fold");
      expect(report.dirs.get("src/misc")?.consumers).toBe("src/main.ts,src/y/n.ts");
    });
  });

  describe("when every member is linked to another and none is private to the group", () => {
    const closed: Files = {
      "src/store/a.ts": 'import { b } from "./b.js";\nimport { c } from "./c.js";',
      "src/store/b.ts": 'import { c } from "./c.js";\nexport const b = c;',
      "src/store/c.ts": "export const c = 1;",
      "src/x/m.ts": 'import { a } from "../store/a.js";\nimport { b } from "../store/b.js";',
      "src/y/n.ts": 'import { b } from "../store/b.js";\nimport { c } from "../store/c.js";',
    };

    it("stands as the third kind although modules outside import every member", () => {
      const report = judge(closed);

      expect(report.dirs.get("src/store")).toStrictEqual({
        verdict: "third",
        members: "3",
        among: "3",
        out: "0",
        "only-members": "0",
        consumers: "src/x/m.ts,src/y/n.ts",
      });
    });

    it("folds when one member neither imports nor is imported by another member", () => {
      const report = judge({
        ...closed,
        "src/store/d.ts": "export const d = 1;",
        "src/x/k.ts": 'import { d } from "../store/d.js";',
      });

      expect(report.dirs.get("src/store")?.verdict).toBe("fold");
    });

    it("stands as the third kind while members import one another more than the rest of the project", () => {
      const report = judge({
        ...closed,
        "src/store/c.ts": 'import { l } from "../x/lone.js";\nexport const c = l;',
        "src/x/lone.ts": "export const l = 1;",
      });

      expect([
        report.dirs.get("src/store")?.verdict,
        report.dirs.get("src/store")?.out,
      ]).toStrictEqual(["third", "1"]);
    });

    it("folds when members import the rest of the project as often as one another", () => {
      const lone = 'import { l } from "../x/lone.js";';
      const report = judge({
        "src/store/a.ts": `import { b } from "./b.js";\nimport { c } from "./c.js";\n${lone}`,
        "src/store/b.ts": `import { c } from "./c.js";\n${lone}\nexport const b = c;`,
        "src/store/c.ts": `${lone}\nexport const c = l;`,
        "src/x/lone.ts": "export const l = 1;",
        "src/x/m.ts": 'import { a } from "../store/a.js";\nimport { b } from "../store/b.js";',
        "src/y/n.ts": 'import { b } from "../store/b.js";\nimport { c } from "../store/c.js";',
      });

      expect([
        report.dirs.get("src/store")?.verdict,
        report.dirs.get("src/store")?.among,
        report.dirs.get("src/store")?.out,
      ]).toStrictEqual(["fold", "3", "3"]);
    });

    it("leaves a package's `__init__.py` out of the test that every member is linked", () => {
      const report = judge({
        "src/store/__init__.py": "",
        "src/store/a.py": "from store import b\n",
        "src/store/b.py": "B = 1\n",
        "src/x/m.py": "from store import a\n",
        "src/y/n.py": "from store import b\n",
      });

      expect(report.dirs.get("src/store")?.verdict).toBe("third");
    });
  });

  describe("when loose modules of an enclosing directory import what a member imports", () => {
    const leaning: Files = {
      "src/core/a.ts": 'import { c } from "./c.js";\nimport { t } from "../targets.js";',
      "src/core/b.ts": 'import { c } from "./c.js";\nimport { t } from "../targets.js";',
      "src/core/c.ts": "export const c = 1;",
      "src/targets.ts": "export const t = 1;",
      "src/one.ts": 'import { t } from "./targets.js";\nimport { a } from "./core/a.js";',
      "src/y/n.ts": 'import { b } from "../core/b.js";',
    };

    it("leaves the import out of the count when two of them import it", () => {
      const report = judge({ ...leaning, "src/two.ts": 'import { t } from "./targets.js";' });

      expect([
        report.dirs.get("src/core")?.verdict,
        report.dirs.get("src/core")?.out,
      ]).toStrictEqual(["first", "0"]);
    });

    it("counts the import when only one of them imports it", () => {
      const report = judge(leaning);

      expect([
        report.dirs.get("src/core")?.verdict,
        report.dirs.get("src/core")?.out,
      ]).toStrictEqual(["fold", "2"]);
    });

    it("counts the import when its two other importers share a sibling directory", () => {
      const report = judge({
        ...leaning,
        "src/one.ts": 'import { a } from "./core/a.js";',
        "src/x/m.ts": 'import { t } from "../targets.js";',
        "src/x/n.ts": 'import { t } from "../targets.js";',
      });

      expect([
        report.dirs.get("src/core")?.verdict,
        report.dirs.get("src/core")?.out,
      ]).toStrictEqual(["fold", "2"]);
    });
  });
});
