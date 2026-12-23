import path from "node:path";

import { describe, expect, it } from "vitest";

import { judge, root, runLayout, useProjectRoot, writeProject } from "./layout-test-helpers.ts";
import type { Files } from "./layout-test-helpers.ts";

useProjectRoot();

describe("layout", () => {
  describe("resolving an import", () => {
    const tsconfig = JSON.stringify({ compilerOptions: { paths: { "@lib/*": ["./src/lib/*"] } } });
    const target = { "src/lib/target.ts": "export const t = 1;" };
    const workspaceRootManifest = JSON.stringify({
      name: "root",
      private: true,
      workspaces: ["packages/*"],
    });
    // A workspace package `@scope/pkg` whose `./foo` export maps through `exportsEntry`.
    const workspacePackage = (exportsEntry: unknown): Files => ({
      "package.json": workspaceRootManifest,
      "packages/pkg/package.json": JSON.stringify({
        name: "@scope/pkg",
        exports: { "./foo": exportsEntry },
      }),
      "packages/pkg/src/lib/foo.ts": "export const f = 1;",
      "src/main.ts": 'import { f } from "@scope/pkg/foo";',
    });
    const resolutionCases: { name: string; files: Files; srcRoots?: string[]; dir?: string }[] = [
      {
        name: "a multi-line static import",
        files: { ...target, "src/main.ts": 'import {\n  t,\n} from "./lib/target.js";' },
      },
      {
        name: "a side-effect import",
        files: { ...target, "src/main.ts": 'import "./lib/target.js";' },
      },
      {
        name: "a type-only import",
        files: { ...target, "src/main.ts": 'import type { T } from "./lib/target.js";' },
      },
      {
        name: "a re-export",
        files: { ...target, "src/main.ts": 'export { t } from "./lib/target.js";' },
      },
      {
        name: "a literal dynamic import",
        files: {
          ...target,
          "src/main.ts": 'export async function load() {\n  return import("./lib/target.js");\n}',
        },
      },
      {
        name: "a static import after a string holding comment markers",
        files: {
          ...target,
          "src/main.ts": 'const u = "http://x/*";\nimport { t } from "./lib/target.js";',
        },
      },
      {
        name: "a directory standing for its index.ts",
        files: {
          "src/lib/index.ts": "export const t = 1;",
          "src/main.ts": 'import { t } from "./lib";',
        },
      },
      {
        name: "a .tsx module named by its .js specifier",
        files: {
          "src/lib/target.tsx": "export const t = 1;",
          "src/main.ts": 'import { t } from "./lib/target.js";',
        },
      },
      {
        name: "a directory standing for its index.tsx",
        files: {
          "src/lib/index.tsx": "export const t = 1;",
          "src/main.ts": 'import { t } from "./lib";',
        },
      },
      {
        name: "a tsconfig paths alias",
        files: {
          ...target,
          "tsconfig.json": tsconfig,
          "src/main.ts": 'import { t } from "@lib/target.js";',
        },
      },
      {
        name: "a workspace package subpath mapped through its exports",
        files: workspacePackage("./dist/lib/foo.js"),
        srcRoots: ["src", "packages/pkg/src"],
        dir: "packages/pkg/src/lib",
      },
      {
        name: "a workspace package subpath whose build target maps to a .tsx source",
        files: {
          "package.json": workspaceRootManifest,
          "packages/pkg/package.json": JSON.stringify({
            name: "@scope/pkg",
            exports: { "./foo": "./dist/lib/foo.js" },
          }),
          "packages/pkg/src/lib/foo.tsx": "export const f = 1;",
          "src/main.ts": 'import { f } from "@scope/pkg/foo";',
        },
        srcRoots: ["src", "packages/pkg/src"],
        dir: "packages/pkg/src/lib",
      },
      {
        name: "a workspace package subpath whose nested export condition names a source file",
        files: workspacePackage({
          import: { "@scope/source": "./src/lib/foo.ts", default: "./dist/esm/foo.js" },
        }),
        srcRoots: ["src", "packages/pkg/src"],
        dir: "packages/pkg/src/lib",
      },
      {
        name: "a workspace package subpath whose declaration target keeps the source path under the build directory",
        files: workspacePackage({ types: "./dist/src/lib/foo.d.ts" }),
        srcRoots: ["src", "packages/pkg/src"],
        dir: "packages/pkg/src/lib",
      },
      {
        name: "a workspace package subpath matched by a wildcard export",
        files: {
          ...workspacePackage("./dist/lib/foo.js"),
          "packages/pkg/package.json": JSON.stringify({
            name: "@scope/pkg",
            exports: { "./*": "./src/lib/*.ts" },
          }),
        },
        srcRoots: ["src", "packages/pkg/src"],
        dir: "packages/pkg/src/lib",
      },
      {
        name: "a bare workspace package import mapped through its root export",
        files: {
          ...workspacePackage("./dist/lib/foo.js"),
          "packages/pkg/package.json": JSON.stringify({
            name: "@scope/pkg",
            exports: { ".": "./src/lib/foo.ts" },
          }),
          "src/main.ts": 'import { f } from "@scope/pkg";',
        },
        srcRoots: ["src", "packages/pkg/src"],
        dir: "packages/pkg/src/lib",
      },
    ];

    for (const resolutionCase of resolutionCases) {
      it(`counts ${resolutionCase.name} as an import`, () => {
        const report = judge(resolutionCase.files, resolutionCase.srcRoots);

        expect(report.dirs.get(resolutionCase.dir ?? "src/lib")?.consumers).toBe("src/main.ts");
      });
    }

    const jsxTextCases: { name: string; markup: string }[] = [
      { name: "a block comment opener", markup: "<p>a /* b</p>" },
      { name: "an unmatched backtick", markup: "<p>press ` to open</p>" },
      { name: "a line comment marker", markup: "<p>see http://x</p>" },
      { name: "an apostrophe", markup: "<p>don't</p>" },
    ];

    it.each(jsxTextCases)("counts an import after JSX text holding $name", ({ markup }) => {
      const report = judge({
        ...target,
        "src/main.tsx": `export const V = () => ${markup}; import { t } from "./lib/target.js";`,
      });

      expect(report.dirs.get("src/lib")?.consumers).toBe("src/main.tsx");
    });

    it("exits 2 naming a source file that does not parse", () => {
      writeProject({ ...target, "src/main.ts": 'import { t } from "./lib/target.js";\nconst = ;' });

      const result = runLayout([root, "--src", "src"]);

      expect(result.status).toBe(2);
      expect(result.stderr).toContain(path.join("src", "main.ts"));
    });

    const unresolvedCases: { name: string; files: Files; specifier: string }[] = [
      {
        name: "a relative path",
        files: { "src/main.ts": 'import { m } from "./missing.js";' },
        specifier: "./missing.js",
      },
      {
        name: "a tsconfig alias",
        files: { "tsconfig.json": tsconfig, "src/main.ts": 'import { m } from "@lib/missing.js";' },
        specifier: "@lib/missing.js",
      },
      {
        name: "a workspace package",
        files: {
          "package.json": workspaceRootManifest,
          "packages/pkg/package.json": JSON.stringify({
            name: "@scope/pkg",
            exports: { "./foo": "./dist/foo.js" },
          }),
          "src/main.ts": 'import { f } from "@scope/pkg/foo";',
        },
        specifier: "@scope/pkg/foo",
      },
    ];

    for (const unresolvedCase of unresolvedCases) {
      it(`lists ${unresolvedCase.name} that resolves to no project file`, () => {
        const report = judge(unresolvedCase.files);

        expect(report.unresolved).toStrictEqual([`src/main.ts ${unresolvedCase.specifier}`]);
      });
    }

    const nonImportCases: { name: string; source: string }[] = [
      {
        name: "a line comment",
        source: 'export const a = 1; // import { m } from "./missing.js";',
      },
      {
        name: "a block comment",
        source:
          '/*\n * import { m } from "./missing.js";\n * export { m } from "./missing.js";\n */',
      },
      {
        name: "a line comment holding a dynamic import",
        source: '// await import("./missing.js");',
      },
      { name: "a string", source: "export const text = 'import { m } from \"./missing.js\"';" },
      {
        name: "a template literal",
        source: 'export const text = `import { m } from "./missing.js"`;',
      },
      { name: "a regex literal", source: 'export const pattern = /import("..")/;' },
    ];

    for (const nonImportCase of nonImportCases) {
      it(`does not count an import inside ${nonImportCase.name}`, () => {
        const report = judge({ "src/main.ts": nonImportCase.source });

        expect(report.unresolved).toStrictEqual([]);
      });
    }

    it("does not list an import of an existing non-code file", () => {
      const report = judge({
        "src/main.ts": 'import actions from "./reviewed-actions.json" with { type: "json" };',
        "src/reviewed-actions.json": "{}",
      });

      expect(report.unresolved).toStrictEqual([]);
    });

    it("ignores npm packages that are not workspace packages", () => {
      const report = judge({
        "package.json": workspaceRootManifest,
        "src/main.ts":
          'import fs from "node:fs";\nimport { z } from "zod";\nimport { x } from "@other/pkg/x";',
      });

      expect(report.unresolved).toStrictEqual([]);
    });
  });

  describe("reading tsconfig path aliases", () => {
    const aliasImport = {
      "src/lib/target.ts": "export const t = 1;",
      "src/main.ts": 'import { t } from "@lib/target.js";',
    };
    const libAlias = (target: string): string =>
      JSON.stringify({ compilerOptions: { paths: { "@lib/*": [target] } } });

    const commentedConfigCases: { name: string; tsconfig: string }[] = [
      {
        name: "a line comment",
        tsconfig:
          '{\n  // aliases\n  "compilerOptions": { "paths": { "@lib/*": ["./src/lib/*"] } }\n}',
      },
      {
        name: "a block comment",
        tsconfig:
          '{\n  /* aliases */\n  "compilerOptions": { "paths": { "@lib/*": ["./src/lib/*"] } }\n}',
      },
      {
        name: "trailing commas",
        tsconfig: '{ "compilerOptions": { "paths": { "@lib/*": ["./src/lib/*",], }, }, }',
      },
      {
        name: "a // inside a string value",
        tsconfig:
          '{\n  "$schema": "https://json.schemastore.org/tsconfig",\n  "compilerOptions": { "paths": { "@lib/*": ["./src/lib/*"] } }\n}',
      },
      {
        name: "a /* inside a string value ahead of a block comment",
        tsconfig:
          '{ "compilerOptions": { "paths": { "@lib/*": ["./src/lib/*"] /* src tree */ } } }',
      },
    ];

    it.each(commentedConfigCases)("reads a tsconfig.json holding $name", ({ tsconfig }) => {
      const report = judge({ ...aliasImport, "tsconfig.json": tsconfig });

      expect(report.dirs.get("src/lib")?.consumers).toBe("src/main.ts");
    });

    const extendsCases: { name: string; configs: Files }[] = [
      {
        name: "a relative base config",
        configs: {
          "tsconfig.json": JSON.stringify({ extends: "./tsconfig.base.json" }),
          "tsconfig.base.json": JSON.stringify({
            compilerOptions: { baseUrl: ".", paths: { "@lib/*": ["src/lib/*"] } },
          }),
        },
      },
      {
        name: "a relative base config named without its .json extension",
        configs: {
          "tsconfig.json": JSON.stringify({ extends: "./tsconfig.base" }),
          "tsconfig.base.json": libAlias("./src/lib/*"),
        },
      },
      {
        name: "an array of base configs, the later overriding the earlier",
        configs: {
          "tsconfig.json": JSON.stringify({ extends: ["./first.json", "./second.json"] }),
          "first.json": libAlias("./elsewhere/*"),
          "second.json": libAlias("./src/lib/*"),
        },
      },
      {
        name: "a chain of base configs, each relative to the config naming it",
        configs: {
          "tsconfig.json": JSON.stringify({ extends: "./configs/middle.json" }),
          "configs/middle.json": JSON.stringify({ extends: "./base.json" }),
          "configs/base.json": libAlias("../src/lib/*"),
        },
      },
      {
        name: "a base config whose paths the extending config overrides",
        configs: {
          "tsconfig.json": JSON.stringify({
            extends: "./tsconfig.base.json",
            compilerOptions: { paths: { "@lib/*": ["./src/lib/*"] } },
          }),
          "tsconfig.base.json": libAlias("./elsewhere/*"),
        },
      },
      {
        name: "a base config whose baseUrl the extending config overrides",
        configs: {
          "tsconfig.json": JSON.stringify({
            extends: "./configs/base.json",
            compilerOptions: { baseUrl: "./src" },
          }),
          "configs/base.json": JSON.stringify({
            compilerOptions: { baseUrl: "./elsewhere", paths: { "@lib/*": ["lib/*"] } },
          }),
        },
      },
      {
        name: "a base config in another directory declaring baseUrl relative to itself",
        configs: {
          "tsconfig.json": JSON.stringify({ extends: "./configs/base.json" }),
          "configs/base.json": JSON.stringify({
            compilerOptions: { baseUrl: "..", paths: { "@lib/*": ["src/lib/*"] } },
          }),
        },
      },
      {
        name: "a base config published as a package under node_modules",
        configs: {
          "tsconfig.json": JSON.stringify({ extends: "@scope/tsconfig" }),
          "node_modules/@scope/tsconfig/tsconfig.json": JSON.stringify({
            compilerOptions: { baseUrl: "../../..", paths: { "@lib/*": ["src/lib/*"] } },
          }),
        },
      },
    ];

    it.each(extendsCases)("inherits aliases from $name", ({ configs }) => {
      const report = judge({ ...aliasImport, ...configs });

      expect(report.dirs.get("src/lib")?.consumers).toBe("src/main.ts");
    });

    // `named` is read inside the test, once the per-test project root exists.
    const badBaseCases: { name: string; configs: Files; named: () => string }[] = [
      {
        name: "a base config that does not exist",
        configs: { "tsconfig.json": JSON.stringify({ extends: "./tsconfig.base.json" }) },
        named: () => path.join(root, "tsconfig.base.json"),
      },
      {
        name: "a base config that is not JSON",
        configs: {
          "tsconfig.json": JSON.stringify({ extends: "./tsconfig.base.json" }),
          "tsconfig.base.json": "{ compilerOptions: ",
        },
        named: () => path.join(root, "tsconfig.base.json"),
      },
      {
        name: "a base config package that is not installed",
        configs: { "tsconfig.json": JSON.stringify({ extends: "@scope/missing" }) },
        named: () => "@scope/missing",
      },
      {
        name: "base configs that extend each other in a cycle",
        configs: {
          "tsconfig.json": JSON.stringify({ extends: "./first.json" }),
          "first.json": JSON.stringify({ extends: "./tsconfig.json" }),
        },
        named: () => path.join(root, "first.json"),
      },
    ];

    it.each(badBaseCases)("exits 2 naming $name", ({ configs, named }) => {
      writeProject({ ...aliasImport, ...configs });

      const result = runLayout([root, "--src", "src"]);

      expect(result.status).toBe(2);
      expect(result.stderr).toContain(named());
    });
  });
});
