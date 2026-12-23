/** TypeScript imports: finding specifiers written as code and resolving them to project files. */

import path from "node:path";

import { Visitor, parseSync } from "oxc-parser";
import type { StringLiteral } from "oxc-parser";

import {
  fail,
  isDirectory,
  isFile,
  isRecord,
  listEntries,
  readJson,
  readJsonWithComments,
} from "./project.ts";
import type { Alias, Import, Project, Resolution } from "./project.ts";

/** Extensions of files that hold code; an import of an existing file with any other is an asset. */
const CODE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
]);

/** The alias settings a tsconfig chain leaves in effect, each traced to where it was declared. */
interface AliasSettings {
  /** Absolute: resolved against the directory of the config declaring it. */
  baseUrl: string | undefined;
  paths: { entries: Record<string, unknown>; declaredIn: string } | undefined;
}

/**
 * The config file an `extends` entry names, the way tsc finds it: a path relative to the
 * extending config, with or without `.json`, or a package config under the nearest
 * `node_modules`.
 *
 * @param specifier - The `extends` entry.
 * @param extending - The config file holding the entry.
 * @returns The absolute path of the base config; a relative entry is returned even when nothing
 *   exists there, so reading it reports the missing file.
 * @throws Exits 2 when a package entry names no config under any enclosing `node_modules`.
 */
function resolveExtends(specifier: string, extending: string): string {
  const dir = path.dirname(extending);
  if (specifier.startsWith("./") || specifier.startsWith("../") || path.isAbsolute(specifier)) {
    const file = path.resolve(dir, specifier);
    return !isFile(file) && isFile(`${file}.json`) ? `${file}.json` : file;
  }
  for (let parent = dir; ; parent = path.dirname(parent)) {
    const packagePath = path.join(parent, "node_modules", specifier);
    const candidates = [
      packagePath,
      `${packagePath}.json`,
      path.join(packagePath, "tsconfig.json"),
    ];
    const found = candidates.find((candidate) => isFile(candidate));
    if (found !== undefined) {
      return found;
    }
    if (path.dirname(parent) === parent) {
      return fail(`cannot resolve extends "${specifier}" in ${extending}: no such package config`);
    }
  }
}

/**
 * The `baseUrl` and `paths` a tsconfig file leaves in effect once its `extends` chain is followed:
 * each base applies in order, and the config's own values override what it inherits.
 *
 * @param file - The absolute path of the config.
 * @param chain - The configs already being read that led to this one, to detect a cycle.
 * @returns The settings in effect.
 * @throws Exits 2 when a config in the chain cannot be read, parsed or resolved, or the chain
 *   extends itself.
 */
function readAliasSettings(file: string, chain: readonly string[]): AliasSettings {
  if (chain.includes(file)) {
    return fail(`circular tsconfig extends: ${[...chain, file].join(" -> ")}`);
  }
  const config = readJsonWithComments(file);
  const { extends: extended, compilerOptions: options } = isRecord(config) ? config : {};
  const bases: unknown[] = Array.isArray(extended) ? extended : [extended];
  const settings: AliasSettings = { baseUrl: undefined, paths: undefined };
  for (const base of bases) {
    if (typeof base !== "string") {
      continue;
    }
    const inherited = readAliasSettings(resolveExtends(base, file), [...chain, file]);
    settings.baseUrl = inherited.baseUrl ?? settings.baseUrl;
    settings.paths = inherited.paths ?? settings.paths;
  }
  if (isRecord(options)) {
    const baseUrl = options["baseUrl"];
    if (typeof baseUrl === "string") {
      settings.baseUrl = path.resolve(path.dirname(file), baseUrl);
    }
    const paths = options["paths"];
    if (isRecord(paths)) {
      settings.paths = { entries: paths, declaredIn: path.dirname(file) };
    }
  }
  return settings;
}

/**
 * The path aliases of the root `tsconfig.json` `compilerOptions.paths`, read the way tsc reads
 * them: comments and trailing commas allowed, `extends` followed. Targets resolve against the
 * `baseUrl` in effect, else against the directory of the config declaring `paths`.
 *
 * @param root - The project root.
 * @returns The aliases, or none when there is no `tsconfig.json` or no `paths` is in effect.
 * @throws Exits 2 when a config in the `extends` chain cannot be read, parsed or resolved, or the
 *   chain extends itself.
 */
export function loadAliases(root: string): Alias[] {
  const tsconfigPath = path.join(root, "tsconfig.json");
  if (!isFile(tsconfigPath)) {
    return [];
  }
  const { baseUrl, paths } = readAliasSettings(tsconfigPath, []);
  if (paths === undefined) {
    return [];
  }
  const base = baseUrl ?? paths.declaredIn;
  const aliases: Alias[] = [];
  for (const [pattern, targets] of Object.entries(paths.entries)) {
    if (!Array.isArray(targets)) {
      continue;
    }
    const star = pattern.indexOf("*");
    aliases.push({
      prefix: star === -1 ? pattern : pattern.slice(0, star),
      suffix: star === -1 ? "" : pattern.slice(star + 1),
      wildcard: star !== -1,
      targets: targets
        .filter((target): target is string => typeof target === "string")
        .map((target) => path.resolve(base, target)),
    });
  }
  return aliases;
}

function workspacePatterns(manifest: unknown): string[] {
  if (!isRecord(manifest)) {
    return [];
  }
  const field = manifest["workspaces"];
  const patterns = isRecord(field) ? field["packages"] : field;
  return Array.isArray(patterns)
    ? patterns.filter((pattern): pattern is string => typeof pattern === "string")
    : [];
}

/** The package directories one `workspaces` pattern names: `dir/*` expands to its subdirectories. */
function workspaceDirs(root: string, pattern: string): string[] {
  if (!pattern.endsWith("/*")) {
    return [path.join(root, pattern)];
  }
  const parent = path.join(root, pattern.slice(0, -2));
  if (!isDirectory(parent)) {
    return [];
  }
  return listEntries(parent)
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(parent, entry.name));
}

/**
 * Maps each workspace package name to its directory, from the root `package.json` `workspaces`.
 *
 * @param root - The project root.
 * @returns Each workspace package name with its absolute directory; empty without a root
 *   `package.json`.
 * @throws Exits 2 when a `package.json` cannot be read or parsed, or a workspace parent directory
 *   cannot be listed.
 */
export function loadWorkspaces(root: string): Map<string, string> {
  const workspaces = new Map<string, string>();
  const manifestPath = path.join(root, "package.json");
  if (!isFile(manifestPath)) {
    return workspaces;
  }
  for (const pattern of workspacePatterns(readJson(manifestPath))) {
    for (const packageDir of workspaceDirs(root, pattern)) {
      const packageManifest = path.join(packageDir, "package.json");
      if (!isFile(packageManifest)) {
        continue;
      }
      const manifest = readJson(packageManifest);
      if (isRecord(manifest) && typeof manifest["name"] === "string") {
        workspaces.set(manifest["name"], packageDir);
      }
    }
  }
  return workspaces;
}

/**
 * The source file a module path names: `.js` stands for `.ts` or `.tsx`, a directory for its
 * `index.ts` or `index.tsx`. A `.ts` file wins over a `.tsx` file of the same name.
 */
function resolveFile(target: string): string | undefined {
  const stem = target.endsWith(".js") ? [target.slice(0, -3)] : [];
  const bases = [...stem, target, path.join(target, "index")];
  const candidates = [target, ...bases.flatMap((base) => [`${base}.ts`, `${base}.tsx`])];
  return candidates.find((candidate) => /\.tsx?$/.test(candidate) && isFile(candidate));
}

/** What a module path names: a source file, an existing non-code file, or nothing. */
function resolveTarget(target: string): Resolution | undefined {
  const file = resolveFile(target);
  if (file !== undefined) {
    return { kind: "file", file };
  }
  return isFile(target) && !CODE_EXTENSIONS.has(path.extname(target))
    ? { kind: "asset" }
    : undefined;
}

/**
 * Every target an `exports` entry names, under any condition key (custom source conditions
 * included), nested conditions and fallback arrays included.
 */
function exportTargets(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(exportTargets);
  }
  return isRecord(value) ? Object.values(value).flatMap(exportTargets) : [];
}

/** The `exports` targets for a subpath (`.` or `./foo`), wildcard keys included. */
function matchExports(exportsField: unknown, subpath: string): string[] {
  if (!isRecord(exportsField)) {
    return subpath === "." ? exportTargets(exportsField) : [];
  }
  const keys = Object.keys(exportsField);
  if (!keys.some((key) => key.startsWith("."))) {
    return subpath === "." ? exportTargets(exportsField) : [];
  }
  const exact = exportTargets(exportsField[subpath]);
  if (exact.length > 0) {
    return exact;
  }
  for (const key of keys) {
    const star = key.indexOf("*");
    if (star === -1) {
      continue;
    }
    const prefix = key.slice(0, star);
    const suffix = key.slice(star + 1);
    if (
      subpath.startsWith(prefix) &&
      subpath.endsWith(suffix) &&
      subpath.length >= key.length - 1
    ) {
      const matched = subpath.slice(prefix.length, subpath.length - suffix.length);
      return exportTargets(exportsField[key]).map((target) => target.split("*").join(matched));
    }
  }
  return [];
}

/**
 * The source paths a build target stands for: its `.d.ts` read as the `.js` it declares, its first
 * directory (the build output) dropped, and the rest tried both as it is and under `src/`. The
 * `.js` is kept so `resolveFile` maps it to `.ts` or `.tsx` like any other module path.
 */
function sourceCandidates(target: string): string[] {
  const segments = target
    .replace(/^\.\//, "")
    .replace(/\.d\.ts$/, ".js")
    .split("/");
  const rest = segments.slice(1).join("/");
  return rest === "" ? ["src"] : [rest, `src/${rest}`];
}

/**
 * The source file behind a workspace package import: the first `exports` target that is itself
 * a source file, else the first build target that maps back to one.
 */
function resolveWorkspace(packageDir: string, subpath: string): string | undefined {
  const manifest = readJson(path.join(packageDir, "package.json"));
  const targets = isRecord(manifest) ? matchExports(manifest["exports"], subpath) : [];
  for (const target of targets) {
    const file = target.endsWith(".d.ts") ? undefined : resolveFile(path.join(packageDir, target));
    if (file !== undefined) {
      return file;
    }
  }
  for (const target of targets) {
    for (const candidate of sourceCandidates(target)) {
      const file = resolveFile(path.join(packageDir, candidate));
      if (file !== undefined) {
        return file;
      }
    }
  }
  return undefined;
}

function resolveAlias(aliases: Alias[], specifier: string): Resolution | undefined {
  let matched = false;
  for (const alias of aliases) {
    const fits = alias.wildcard
      ? specifier.startsWith(alias.prefix) && specifier.endsWith(alias.suffix)
      : specifier === alias.prefix;
    if (!fits) {
      continue;
    }
    matched = true;
    const middle = alias.wildcard
      ? specifier.slice(alias.prefix.length, specifier.length - alias.suffix.length)
      : "";
    for (const target of alias.targets) {
      const resolution = resolveTarget(target.split("*").join(middle));
      if (resolution !== undefined) {
        return resolution;
      }
    }
  }
  return matched ? { kind: "unresolved" } : undefined;
}

function resolveSpecifier(project: Project, importer: string, specifier: string): Resolution {
  if (specifier.startsWith(".")) {
    return resolveTarget(path.resolve(path.dirname(importer), specifier)) ?? { kind: "unresolved" };
  }
  const aliased = resolveAlias(project.aliases, specifier);
  if (aliased !== undefined) {
    return aliased;
  }
  for (const [name, packageDir] of project.workspaces) {
    if (specifier === name || specifier.startsWith(`${name}/`)) {
      const subpath = specifier === name ? "." : `.${specifier.slice(name.length)}`;
      const file = resolveWorkspace(packageDir, subpath);
      return file === undefined ? { kind: "unresolved" } : { kind: "file", file };
    }
  }
  return { kind: "external" };
}

/**
 * The specifier of every import in a file, in source order: `import … from`, side-effect imports,
 * `export … from`, `import("…")` with a string literal, and `import("…")` types. The file's
 * extension picks the dialect, so a `.tsx` file is read with JSX.
 *
 * @param importer - The absolute path of the file; its extension picks the dialect.
 * @param source - The file's content.
 * @returns The specifier of every import, in source order.
 * @throws Exits 2 naming the file when it does not parse.
 */
function importSpecifiers(importer: string, source: string): string[] {
  const { program, errors } = parseSync(importer, source);
  const [firstError] = errors;
  if (firstError !== undefined) {
    return fail(`cannot parse ${importer}: ${firstError.message}`);
  }
  const specifiers: string[] = [];
  const add = (literal: StringLiteral | null): void => {
    if (literal !== null && literal.value !== "") {
      specifiers.push(literal.value);
    }
  };
  new Visitor({
    ImportDeclaration: (node) => {
      add(node.source);
    },
    ExportNamedDeclaration: (node) => {
      add(node.source);
    },
    ExportAllDeclaration: (node) => {
      add(node.source);
    },
    TSImportType: (node) => {
      add(node.source);
    },
    ImportExpression: (node) => {
      if (node.source.type === "Literal" && typeof node.source.value === "string") {
        add(node.source);
      }
    },
  }).visit(program);
  return specifiers;
}

/**
 * Every TypeScript import in a file, resolved.
 *
 * @param project - The project the imports resolve in.
 * @param importer - The absolute path of the importing file.
 * @param source - The file's content.
 * @returns One entry per import, with its specifier and resolution.
 * @throws Exits 2 when the file does not parse, or a workspace package's `package.json` cannot be
 *   read or parsed.
 */
export function typescriptImports(project: Project, importer: string, source: string): Import[] {
  return importSpecifiers(importer, source).map((specifier) => ({
    specifier,
    resolution: resolveSpecifier(project, importer, specifier),
  }));
}
