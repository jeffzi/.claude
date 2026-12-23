/** Python imports: finding `import` and `from` statements written as code and resolving them. */

import path from "node:path";

import { blank, isDirectory, isFile } from "./project.ts";
import type { Import, Project, Resolution } from "./project.ts";

/**
 * Matched against masked Python source (see `maskPython`), with line continuations joined. A
 * statement starts a line, or follows `;` or the `:` of a one-line block (`if x: import y`).
 */
const PYTHON_IMPORT_PATTERN = /(?:^|[;:])[ \t]*import[ \t]+([^\n;]+)/gm;
const PYTHON_FROM_PATTERN =
  /(?:^|[;:])[ \t]*from[ \t]+(\.+[\w.]*|[\w.]+)[ \t]+import[ \t]*(\([^)]*\)|[^\n;]+)/gm;

/** End offset (exclusive) of the Python string literal that opens at `start`. */
function pythonStringEnd(source: string, start: number): number {
  const quote = source[start] ?? "";
  const triple = source.startsWith(quote.repeat(3), start);
  const close = triple ? quote.repeat(3) : quote;
  let i = start + close.length;
  while (i < source.length) {
    if (source[i] === "\\") {
      i += 2;
    } else if (source.startsWith(close, i)) {
      return i + close.length;
    } else if (!triple && source[i] === "\n") {
      return i;
    } else {
      i += 1;
    }
  }
  return source.length;
}

/**
 * Blanks comments and string literals (docstrings included), keeping line breaks, so a pattern
 * run over the result matches code only.
 */
function maskPython(source: string): string {
  let masked = "";
  let i = 0;
  while (i < source.length) {
    const char = source[i] ?? "";
    let end: number;
    if (char === "#") {
      const newline = source.indexOf("\n", i);
      end = newline === -1 ? source.length : newline;
      masked += blank(source.slice(i, end));
    } else if (char === '"' || char === "'") {
      end = pythonStringEnd(source, i);
      masked += blank(source.slice(i, end));
    } else {
      end = i + 1;
      masked += char;
    }
    i = end;
  }
  return masked;
}

/** The dotted names of an import list, aliases and parentheses dropped. */
function importedNames(list: string): string[] {
  return list
    .replace(/[()]/g, " ")
    .split(",")
    .map((entry) => entry.trim().split(/\s+/)[0] ?? "")
    .filter((name) => name !== "");
}

/** The file a Python module path names (`base.py`, or `base/__init__.py` for a package). */
function pythonModule(base: string): string | undefined {
  return [`${base}.py`, path.join(base, "__init__.py")].find(isFile);
}

/** Whether `base` is a Python module (`base.py`) or a package directory. */
function isPythonPath(base: string): boolean {
  return isFile(`${base}.py`) || isDirectory(base);
}

/**
 * Where a dotted Python name points, without extension: the path of an existing module or
 * package, `unresolved` when it names a project path that does not exist, `external` when its
 * first part is no project package or module.
 */
function locatePython(project: Project, importer: string, name: string): string | Resolution {
  const dots = /^\.*/.exec(name)?.[0].length ?? 0;
  const parts = name
    .slice(dots)
    .split(".")
    .filter((part) => part !== "");
  if (dots > 0) {
    const base = path.resolve(
      path.dirname(importer),
      ...Array<string>(dots - 1).fill(".."),
      ...parts,
    );
    return isPythonPath(base) ? base : { kind: "unresolved" };
  }
  for (const srcRoot of project.srcRoots) {
    const base = path.join(srcRoot, ...parts);
    if (isPythonPath(base)) {
      return base;
    }
  }
  const [top = ""] = parts;
  const isProject = project.srcRoots.some((srcRoot) => isPythonPath(path.join(srcRoot, top)));
  return { kind: isProject ? "unresolved" : "external" };
}

/**
 * Every Python import written as code, resolved: one per module an `import` or `from` names.
 *
 * @param project - The project the imports resolve in.
 * @param importer - The absolute path of the importing file.
 * @param source - The file's content.
 * @returns One entry per imported module, with its specifier and resolution.
 */
export function pythonImports(project: Project, importer: string, source: string): Import[] {
  const masked = maskPython(source).replace(/\\\r?\n/g, " ");
  const imports: Import[] = [];
  const toModule = (specifier: string, base: string): void => {
    const file = pythonModule(base);
    imports.push({
      specifier,
      resolution: file === undefined ? { kind: "unresolved" } : { kind: "file", file },
    });
  };

  for (const match of masked.matchAll(PYTHON_IMPORT_PATTERN)) {
    for (const name of importedNames(match[1] ?? "")) {
      const located = locatePython(project, importer, name);
      if (typeof located === "string") {
        toModule(name, located);
      } else {
        imports.push({ specifier: name, resolution: located });
      }
    }
  }

  for (const match of masked.matchAll(PYTHON_FROM_PATTERN)) {
    const from = match[1] ?? "";
    const located = locatePython(project, importer, from);
    if (typeof located !== "string") {
      imports.push({ specifier: from, resolution: located });
      continue;
    }
    for (const name of importedNames(match[2] ?? "")) {
      const submodule = name === "*" ? undefined : pythonModule(path.join(located, name));
      if (submodule !== undefined) {
        const specifier = `${from}${from.endsWith(".") ? "" : "."}${name}`;
        imports.push({ specifier, resolution: { kind: "file", file: submodule } });
      } else {
        toModule(from, located);
      }
    }
  }
  return imports;
}
