/**
 * Import counts behind the directory rule: for every directory under the source roots, whether
 * it stands as a group of the first, second or third kind, or folds.
 *
 * Run directly with node (>= 22.18 for native type stripping), no build step and no dependencies:
 *
 * ```bash
 * node layout.ts <project root> --src <dir> [--src <dir>...] [--layout <file.json>]
 * ```
 *
 * The modules are the `.ts`, `.tsx` and `.py` files under the source roots (relative to the
 * project root), minus declaration files and tests: `*.test.ts`, `*.spec.ts` (and their `.tsx`
 * forms), `test_*.py`, `*_test.py`, `conftest.py`, and anything under a `test/` or `tests/`
 * directory. Directories named `node_modules` and hidden directories (names starting with `.`) are
 * skipped as well. A project may hold both languages; each file is read by its extension. Tests are
 * never importers; every other module is, entry files and registrars included, except
 * `__init__.py` and `__main__.py`.
 *
 * TypeScript: an import is any `from "…"` (static, type-only, re-export), a bare `import "…"`, or
 * a literal `import("…")`, written as code: inside a comment or a string it is not an import.
 * Specifiers resolve as relative paths, tsconfig `paths` aliases, or workspace packages through
 * their `package.json` `exports`: any condition's target that is a source file, else a build
 * target (`dist/*.js`, `dist/*.d.ts`) mapped back to source. An import of an existing non-code
 * file (JSON, CSS) and any other bare specifier are ignored.
 *
 * Python: an import is an `import a.b` or `from x import y` statement written as code, at any
 * indentation (inside a function, under `if TYPE_CHECKING:`), parenthesized lists included.
 * Absolute names resolve against each source root, relative ones (`.`, `..pkg`) against the
 * importer's package. `from x import y` imports the submodule `x.y` when there is one, else the
 * module `x` itself (`x/__init__.py` for a package). A name whose first part is no package or
 * module under a source root (standard library, third party) is ignored.
 *
 * Go: a project with a `go.mod` at its root is read through `go list ./...`, never by parsing
 * `.go` files, and its `.ts`, `.tsx` and `.py` files are not read. Each package under a source
 * root is a module, named by its directory (`.` for the module root); a directory holds the
 * package that sits in it and every package below it. A package's importers are the packages whose non-test files
 * import it; `main` packages are never importers nor members, and imports of packages outside the
 * module (standard library, third party) are ignored.
 *
 * The report goes to stdout: one line per directory that holds modules, then one per group that
 * qualifies for a directory but has none, then one per group of those resolved into a proposal where
 * no module appears twice, then one per group of the `--layout` file, then one per import that
 * looks like a project path but resolves to no project file:
 *
 * ```text
 * dir <path> first|second|first,second|third|fold [consumer=<file or dir/>] <counts>
 * pkg <path> users=<n> stands|one-user <package>|home <package> consumers=<packages>
 * missing first|second|first,second <member,...> [consumer=<file or dir/>] <counts>
 * proposed first|second|first,second <member,...> [consumer=<file or dir/>] <counts>
 * layout <name> first|second|first,second|third|fold [consumer=<file or dir/>] <counts>
 * layout <name> swallows [consumer=<file or dir/>] <counts> swallowed=<member,...;member,...>
 * unresolved <importer> <specifier>
 * ```
 *
 * where `<counts>` is `members=<n> among=<n> out=<n> only-members=<n> consumers=<files>`.
 *
 * `--layout` takes a JSON object mapping each proposed group name to the paths of its modules,
 * relative to the project root. Each group is judged as if its modules sat in a directory of
 * their own; nothing moves. A path that names no module, or a module listed in two groups, is an
 * error. A group that qualifies for a directory and holds every member of a `proposed` group and a
 * module outside it, other than that group's consumer module, swallows that group: its verdict is
 * `swallows` in place of its kind, and
 * `swallowed=` lists the members of each swallowed group, groups separated by `;`. A group that
 * folds keeps `fold`.
 *
 * In Go a directory is a package, so the directory rule does not judge a directory that holds one
 * package and no package below it: Go's package rule does, and its line is `pkg` instead of `dir`.
 * With one user it is `one-user`; with two or more, `home` when exactly one user is imported by
 * every other user. Either names the package it folds into unless a size, build or package block
 * applies (not judged here). Otherwise it stands.
 *
 * A missing group of the first kind is a connected cluster of the import graph within one
 * directory that meets the first-kind test. The graph leaves out modules nothing imports (entry
 * files and registrars) and hubs, modules two or more directories import; a hub then joins a
 * cluster when every importer it has in that directory is a member, or, with no importer there,
 * when it imports a member. A missing group of the second kind is the two or more modules of one
 * directory only one consumer imports, plus the modules of that directory only the consumer and
 * the group import. Neither takes a module of a directory that stands.
 *
 * The proposal keeps every first-kind group whole, the larger first when two overlap (the earlier
 * line on a tie). Each second-kind group loses the modules a kept group holds, the larger kept
 * first; a group that lost modules is judged again as if what remains sat in a directory of its
 * own, and stays only when it still qualifies with two or more members. A `proposed` line carries
 * the verdict and counts of the group as kept.
 *
 * - `among`: imports from one member of another.
 * - `out`: imports from a member of a module outside the group, leaving out modules that two or
 *   more directories other than this one import.
 * - `only-members`: members imported by other members and nothing else.
 * - `consumers`: the files outside the group that import a member.
 * - `consumer`: for the second kind, the one module or directory that imports the group, or the
 *   one member that everything outside imports through.
 *
 * Exit code: 0 whenever a report is printed, 2 for a usage error, a file that cannot be read or
 * parsed, a tsconfig `extends` chain that cannot be resolved or that loops, or a Go module whose
 * packages `go list` cannot list (its error goes to stderr).
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { missingGroups } from "./missing-groups.ts";
import type { MissingGroup } from "./missing-groups.ts";
import {
  addImport,
  commonDir,
  fail,
  isDirectory,
  isFile,
  isImporter,
  isRecord,
  isStringArray,
  isWithin,
  parentDir,
  readJson,
  readText,
  reason,
  toRelative,
  walk,
} from "./project.ts";
import type { ImportGraph, ImportersOf, Project } from "./project.ts";
import { proposedGroups, swallowedGroups } from "./proposed-groups.ts";
import { pythonImports } from "./python-imports.ts";
import { loadAliases, loadWorkspaces, typescriptImports } from "./typescript-imports.ts";
import { judgeDirectory, judgeGroup } from "./verdicts.ts";
import type { DirectoryReport, GroupVerdict } from "./verdicts.ts";

const USAGE =
  "usage: node layout.ts <project root> --src <dir> [--src <dir>...] [--layout <file.json>]";

interface GoPackage {
  dir: string;
  importPath: string;
  name: string;
  imports: string[];
}

/** Reads the `.ts`, `.tsx` and `.py` modules under the source roots and resolves their imports. */
function readSourceGraph(project: Project): ImportGraph {
  const absoluteModules: string[] = [];
  const absoluteDirs: string[] = [];
  for (const srcRoot of project.srcRoots) {
    walk(srcRoot, absoluteModules, absoluteDirs);
  }

  const moduleSet = new Set(absoluteModules);
  const importersOf: ImportersOf = new Map();
  const unresolved = new Set<string>();
  for (const importer of absoluteModules.filter(isImporter)) {
    const source = readText(importer);
    const importerPath = toRelative(project.root, importer);
    const imports = importer.endsWith(".py")
      ? pythonImports(project, importer, source)
      : typescriptImports(project, importer, source);
    for (const { specifier, resolution } of imports) {
      if (resolution.kind === "unresolved") {
        unresolved.add(`${importerPath} ${specifier}`);
      } else if (
        resolution.kind === "file" &&
        resolution.file !== importer &&
        moduleSet.has(resolution.file)
      ) {
        addImport(importersOf, toRelative(project.root, resolution.file), importerPath);
      }
    }
  }

  return {
    modules: absoluteModules.map((module) => toRelative(project.root, module)),
    dirs: absoluteDirs.map((dir) => toRelative(project.root, dir)),
    importersOf,
    unresolved,
  };
}

/**
 * Lists the packages of the Go module at `root` through the Go toolchain.
 *
 * @param root - The module root, holding `go.mod`.
 * @returns Every package `go list ./...` reports, with the imports of its non-test files.
 * @throws Exits 2 with the toolchain's error when `go` cannot run or `go list` fails.
 */
function listGoPackages(root: string): GoPackage[] {
  const result = spawnSync("go", ["list", "-json=Dir,ImportPath,Name,Imports", "./..."], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.error !== undefined) {
    fail(`cannot run go list in ${root}: ${reason(result.error)}`);
  }
  if (result.status !== 0) {
    const stderr = result.stderr.trim();
    fail(stderr === "" ? `go list in ${root} exited with status ${String(result.status)}` : stderr);
  }

  // `go list -json` prints one object after another with no separator; only top-level braces sit
  // at the start of a line, nested fields are indented.
  const stream = result.stdout.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(`[${stream.replace(/\n}\n{/g, "\n},\n{")}]`);
  } catch (error) {
    fail(`cannot parse go list output in ${root}: ${reason(error)}`);
  }
  if (!Array.isArray(parsed)) {
    fail(`cannot parse go list output in ${root}: expected a stream of package objects`);
  }
  return parsed.map((entry: unknown): GoPackage => {
    const { Dir, ImportPath, Name, Imports } = isRecord(entry) ? entry : {};
    if (
      typeof Dir !== "string" ||
      typeof ImportPath !== "string" ||
      typeof Name !== "string" ||
      !(Imports === undefined || isStringArray(Imports))
    ) {
      return fail(
        `cannot parse go list output in ${root}: unexpected package ${JSON.stringify(entry)}`,
      );
    }
    return { dir: Dir, importPath: ImportPath, name: Name, imports: Imports ?? [] };
  });
}

/**
 * Builds the graph of a Go module's packages under the source roots, each named by its directory.
 * Every directory from a package's own up to (not including) its source root is judged.
 */
function readGoGraph(project: Project): ImportGraph {
  const srcRoots = project.srcRoots.map((srcRoot) => toRelative(project.root, srcRoot));
  const packages = listGoPackages(project.root);
  // `go list` reports each `Dir` with symlinks resolved, so the root must be resolved too.
  const realRoot = fs.realpathSync(project.root);
  const packageDirs = new Map<string, string>();
  for (const pkg of packages) {
    const relative = toRelative(realRoot, pkg.dir);
    if (pkg.name !== "main" && srcRoots.some((srcRoot) => isWithin(relative, srcRoot))) {
      packageDirs.set(pkg.importPath, relative === "" ? "." : relative);
    }
  }

  const importersOf: ImportersOf = new Map();
  const dirs = new Set<string>();
  for (const pkg of packages) {
    const importer = packageDirs.get(pkg.importPath);
    if (importer === undefined) {
      continue;
    }
    for (const imported of pkg.imports) {
      const target = packageDirs.get(imported);
      if (target !== undefined && target !== importer) {
        addImport(importersOf, target, importer);
      }
    }
    const srcRoot = srcRoots.find((root) => isWithin(importer, root)) ?? "";
    for (let dir = importer; dir !== "." && dir !== "" && dir !== srcRoot; dir = parentDir(dir)) {
      dirs.add(dir);
    }
  }

  return {
    modules: [...packageDirs.values()],
    dirs: [...dirs],
    importersOf,
    unresolved: new Set<string>(),
  };
}

function countFields({ consumer, counts }: GroupVerdict, members: number): string[] {
  return [
    ...(consumer === undefined ? [] : [`consumer=${consumer}`]),
    `members=${members}`,
    `among=${counts.among}`,
    `out=${counts.out}`,
    `only-members=${counts.onlyMembers}`,
    `consumers=${counts.consumers.join(",")}`,
  ];
}

/** The `dir` or `layout` line: `tag`, the group's `name`, its verdict, then its counts. */
function formatVerdict(tag: "dir" | "layout", name: string, report: DirectoryReport): string {
  return [
    tag,
    name,
    report.kinds.length > 0 ? report.kinds.join(",") : "fold",
    ...countFields(report, report.members),
  ].join(" ");
}

/**
 * The `layout` line of a group that swallows proposed groups: `swallows` in place of its kind, its
 * counts, then the members of each swallowed group.
 */
function formatSwallows(name: string, report: DirectoryReport, swallowed: MissingGroup[]): string {
  return [
    "layout",
    name,
    "swallows",
    ...countFields(report, report.members),
    `swallowed=${swallowed.map((group) => group.members.join(",")).join(";")}`,
  ].join(" ");
}

/**
 * The `layout` line of a group built by hand, judged as if its modules sat in a directory of their
 * own: `swallows` when it qualifies for a directory and swallows some of the `proposed` groups.
 */
function formatLayoutGroup(
  name: string,
  members: ReadonlySet<string>,
  importersOf: ImportersOf,
  proposed: MissingGroup[],
): string {
  const base = commonDir([...members]);
  const report = judgeGroup(base === "" ? name : `${base}/${name}`, members, importersOf);
  const swallowed = swallowedGroups(members, proposed);
  return report.kinds.length > 0 && swallowed.length > 0
    ? formatSwallows(name, report, swallowed)
    : formatVerdict("layout", name, report);
}

/** Whether directory `dir` holds exactly one module, the Go package that is `dir` itself. */
function isLonePackage(dir: string, modules: string[]): boolean {
  const members = modules.filter((module) => isWithin(module, dir));
  return members.length === 1 && members[0] === dir;
}

/**
 * The one user of a shared package that every other user imports directly: nobody loads the
 * package without loading that user, so the package belongs there.
 *
 * @param users - The packages importing the shared package, two or more.
 * @param importersOf - The importers of each module.
 * @returns That user, or `undefined` when no user, or more than one, is imported by all the others.
 */
function homeOf(users: string[], importersOf: ImportersOf): string | undefined {
  const homes = users.filter((candidate) => {
    const importers = importersOf.get(candidate);
    return users.every((user) => user === candidate || importers?.has(user) === true);
  });
  return homes.length === 1 ? homes[0] : undefined;
}

/**
 * Go's package rule for the package at `dir`: it goes to its user when exactly one package imports
 * it, or to the user every other user imports; otherwise it stands.
 */
function formatPackage(dir: string, importersOf: ImportersOf): string {
  const users = [...(importersOf.get(dir) ?? [])].toSorted();
  const [user] = users;
  const home = users.length > 1 ? homeOf(users, importersOf) : undefined;
  let verdict = "stands";
  if (users.length === 1 && user !== undefined) {
    verdict = `one-user ${user}`;
  } else if (home !== undefined) {
    verdict = `home ${home}`;
  }
  return ["pkg", dir, `users=${users.length}`, verdict, `consumers=${users.join(",")}`].join(" ");
}

function formatGroup(tag: "missing" | "proposed", group: MissingGroup): string {
  return [
    tag,
    group.kinds.join(","),
    group.members.join(","),
    ...countFields(group, group.members.length),
  ].join(" ");
}

/**
 * Reads a proposed layout: a JSON object mapping each group name to the paths of its modules,
 * relative to the project root.
 *
 * @param file - The layout file.
 * @param root - The project root the module paths are relative to.
 * @param modules - The project's modules, project-relative.
 * @returns Each group name with its members, project-relative, in file order.
 * @throws Exits 2 when the file cannot be read or parsed, does not map names to arrays of paths,
 *   names a path that is no module, or lists a module in two groups.
 */
function loadLayout(
  file: string,
  root: string,
  modules: ReadonlySet<string>,
): Map<string, Set<string>> {
  const layout = readJson(file);
  if (!isRecord(layout)) {
    fail(
      `invalid layout ${file}: expected an object mapping each group name to an array of module paths`,
    );
  }
  const groups = new Map<string, Set<string>>();
  const groupOf = new Map<string, string>();
  for (const [name, paths] of Object.entries(layout)) {
    if (!isStringArray(paths)) {
      fail(`invalid layout ${file}: group ${name} is not an array of module paths`);
    }
    const members = new Set<string>();
    for (const entry of paths) {
      const relative = toRelative(root, path.resolve(root, entry));
      const module = relative === "" ? "." : relative;
      if (!modules.has(module)) {
        fail(`layout ${file}: ${entry} in group ${name} names no module`);
      }
      const other = groupOf.get(module);
      if (other !== undefined) {
        fail(`layout ${file}: ${entry} is listed in both group ${other} and group ${name}`);
      }
      groupOf.set(module, name);
      members.add(module);
    }
    groups.set(name, members);
  }
  return groups;
}

function parseCli(argv: string[]): {
  root: string;
  srcRoots: string[];
  layout: string | undefined;
} {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { src: { type: "string", multiple: true }, layout: { type: "string" } },
    });
  } catch (error) {
    return fail(`${reason(error)}\n${USAGE}`);
  }
  const { positionals, values } = parsed;
  const [root] = positionals;
  const srcRoots = values.src ?? [];
  if (positionals.length !== 1 || root === undefined || srcRoots.length === 0) {
    return fail(USAGE);
  }
  return { root: path.resolve(root), srcRoots, layout: values.layout };
}

function main(argv: string[]): void {
  const { root, srcRoots, layout } = parseCli(argv);
  const absoluteRoots = srcRoots.map((srcRoot) => path.resolve(root, srcRoot));
  const project: Project = {
    root,
    srcRoots: absoluteRoots,
    aliases: loadAliases(root),
    workspaces: loadWorkspaces(root),
  };

  for (const absolute of absoluteRoots) {
    if (!isDirectory(absolute)) {
      fail(`source root is not a directory: ${absolute}`);
    }
  }

  const { modules, dirs, importersOf, unresolved } = isFile(path.join(root, "go.mod"))
    ? readGoGraph(project)
    : readSourceGraph(project);
  const layoutGroups =
    layout === undefined
      ? new Map<string, Set<string>>()
      : loadLayout(layout, root, new Set(modules));
  const reports = dirs
    .toSorted()
    .map((dir) => judgeDirectory(dir, modules, importersOf))
    .filter((report) => report.members > 0);
  const standing = reports.filter((report) => report.kinds.length > 0).map((report) => report.dir);
  const lines = reports.map((report) =>
    isLonePackage(report.dir, modules)
      ? formatPackage(report.dir, importersOf)
      : formatVerdict("dir", report.dir, report),
  );
  const missing = missingGroups(modules, importersOf, standing);
  const missingLines = new Map(missing.map((group) => [formatGroup("missing", group), group]));
  const reportOrder = [...missingLines.keys()].toSorted();
  lines.push(...reportOrder);
  const inReportOrder = reportOrder.flatMap((line) => missingLines.get(line) ?? []);
  const kept = proposedGroups(inReportOrder, modules, importersOf);
  lines.push(...kept.map((group) => formatGroup("proposed", group)).toSorted());
  for (const [name, members] of layoutGroups) {
    lines.push(formatLayoutGroup(name, members, importersOf, kept));
  }
  for (const entry of [...unresolved].toSorted()) {
    lines.push(`unresolved ${entry}`);
  }

  // No process.exit after this write: Node writes to a pipe asynchronously, and exiting would drop
  // whatever the reader has not yet taken. Returning lets the event loop drain stdout first.
  process.stdout.write(lines.length > 0 ? `${lines.join("\n")}\n` : "");
}

main(process.argv.slice(2));
