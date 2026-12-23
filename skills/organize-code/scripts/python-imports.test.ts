import { describe, expect, it } from "vitest";

import { judge, useProjectRoot } from "./layout-test-helpers.ts";

useProjectRoot();

describe("layout", () => {
  describe("resolving a Python import", () => {
    const target = { "src/pkg/target.py": "T = 1\n" };

    it("judges Python and TypeScript modules side by side in one project", () => {
      const report = judge({
        "src/web/view.ts": "export const v = 1;",
        "src/web/style.ts": "export const s = 1;",
        "src/app.ts": 'import { v } from "./web/view.js";\nimport { s } from "./web/style.js";',
        "src/pkg/a.py": "A = 1\n",
        "src/pkg/b.py": "B = 1\n",
        "src/main.py": "import pkg.a\nimport pkg.b\n",
      });

      expect([
        report.dirs.get("src/web")?.consumer,
        report.dirs.get("src/pkg")?.consumer,
      ]).toStrictEqual(["src/app.ts", "src/main.py"]);
    });

    const importCases: {
      name: string;
      importer: string;
      source: string;
      srcRoots?: string[];
      dir?: string;
    }[] = [
      {
        name: "a plain import of a dotted module",
        importer: "src/main.py",
        source: "import pkg.target\n",
      },
      {
        name: "a from-import out of a module",
        importer: "src/main.py",
        source: "from pkg.target import T\n",
      },
      {
        name: "a from-import of a submodule",
        importer: "src/main.py",
        source: "from pkg import target\n",
      },
      {
        name: "an aliased plain import",
        importer: "src/main.py",
        source: "import pkg.target as t\n",
      },
      {
        name: "an aliased from-import of a submodule",
        importer: "src/main.py",
        source: "from pkg import target as t\n",
      },
      {
        name: "a parenthesized from-import spanning lines",
        importer: "src/main.py",
        source: "from pkg import (\n    other,\n    target,\n)\n",
      },
      {
        name: "an import inside a function",
        importer: "src/main.py",
        source: "def run() -> None:\n    import pkg.target\n",
      },
      {
        name: "a from-import under TYPE_CHECKING",
        importer: "src/main.py",
        source:
          "from typing import TYPE_CHECKING\n\nif TYPE_CHECKING:\n    from pkg.target import T\n",
      },
      {
        name: "a relative from-import climbing to a parent package",
        importer: "src/app/main.py",
        source: "from ..pkg.target import T\n",
      },
      {
        name: "an absolute import resolved against a second source root",
        importer: "src/main.py",
        source: "from tool.target import T\n",
        srcRoots: ["src", "tools"],
        dir: "tools/tool",
      },
    ];

    for (const importCase of importCases) {
      it(`counts ${importCase.name} as an import`, () => {
        const dir = importCase.dir ?? "src/pkg";
        const report = judge(
          { [`${dir}/target.py`]: "T = 1\n", [importCase.importer]: importCase.source },
          importCase.srcRoots,
        );

        expect(report.dirs.get(dir)?.consumers).toBe(importCase.importer);
      });
    }

    const siblingCases: { name: string; source: string }[] = [
      { name: "a sibling module named in a relative from-import", source: "from . import b\n" },
      { name: "a relative from-import out of a sibling module", source: "from .b import B\n" },
    ];

    for (const siblingCase of siblingCases) {
      it(`counts ${siblingCase.name} as an import among the package's modules`, () => {
        const report = judge({
          "src/pkg/a.py": siblingCase.source,
          "src/pkg/b.py": "B = 1\n",
          "src/main.py": "import pkg.a\n",
        });

        expect(report.dirs.get("src/pkg")?.among).toBe("1");
      });
    }

    const nonImportCases: { name: string; source: string }[] = [
      { name: "a comment", source: "# import pkg.target\nX = 1\n" },
      { name: "a docstring", source: '"""Run the tool.\n\nimport pkg.target\n"""\n' },
    ];

    for (const nonImportCase of nonImportCases) {
      it(`does not count an import inside ${nonImportCase.name}`, () => {
        const report = judge({
          ...target,
          "src/main.py": nonImportCase.source,
          "src/other.py": "import pkg.target\n",
        });

        expect(report.dirs.get("src/pkg")?.consumers).toBe("src/other.py");
      });
    }

    it("never counts __init__.py or __main__.py as importers", () => {
      const report = judge({
        ...target,
        "src/app/__init__.py": "from pkg.target import T\n",
        "src/cli/__main__.py": "from pkg.target import T\n",
        "src/main.py": "import pkg.target\n",
      });

      expect(report.dirs.get("src/pkg")?.consumers).toBe("src/main.py");
    });

    it("never counts Python tests or test helpers as importers or members", () => {
      const report = judge({
        ...target,
        "src/pkg/other.py": "O = 1\n",
        "src/pkg/test_target.py": "import pkg.target\n",
        "src/pkg/other_test.py": "import pkg.other\n",
        "src/conftest.py": "import pkg.target\n",
        "src/tests/helper.py": "import pkg.other\n",
        "src/main.py": "import pkg.target\nimport pkg.other\n",
      });

      expect([
        report.dirs.get("src/pkg")?.members,
        report.dirs.get("src/pkg")?.consumers,
      ]).toStrictEqual(["2", "src/main.py"]);
    });

    it("counts a from-import of a name that is no submodule as an import of the package's __init__.py", () => {
      const report = judge({
        ...target,
        "src/pkg/__init__.py": "from pkg.target import T\n",
        "src/main.py": "from pkg import T\n",
      });

      expect([report.dirs.get("src/pkg")?.consumers, report.unresolved]).toStrictEqual([
        "src/main.py",
        [],
      ]);
    });

    const unresolvedCases: { name: string; importer: string; source: string; specifier: string }[] =
      [
        {
          name: "an absolute",
          importer: "src/main.py",
          source: "from pkg.missing import M\n",
          specifier: "pkg.missing",
        },
        {
          name: "a relative",
          importer: "src/pkg/a.py",
          source: "from .missing import M\n",
          specifier: ".missing",
        },
      ];

    for (const unresolvedCase of unresolvedCases) {
      it(`lists ${unresolvedCase.name} import of a project package path that names no module`, () => {
        const report = judge({ ...target, [unresolvedCase.importer]: unresolvedCase.source });

        expect(report.unresolved).toStrictEqual([
          `${unresolvedCase.importer} ${unresolvedCase.specifier}`,
        ]);
      });
    }

    it("ignores imports of modules outside the project", () => {
      const report = judge({
        ...target,
        "src/main.py":
          "import os\nfrom collections import abc\nimport requests.adapters\nfrom pkg.target import T\n",
      });

      expect([report.dirs.get("src/pkg")?.consumers, report.unresolved]).toStrictEqual([
        "src/main.py",
        [],
      ]);
    });
  });
});
