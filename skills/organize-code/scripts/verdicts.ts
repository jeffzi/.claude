/** The directory rule's counts and verdict for one group of modules. */

import { commonDir, isImporter, isUnder, isWithin, parentDir } from "./project.ts";
import type { ImportersOf } from "./project.ts";

export interface GroupCounts {
  among: number;
  out: number;
  onlyMembers: number;
  consumers: string[];
  /** Members a module outside the group imports. */
  enteredFromOutside: Set<string>;
  /** Members that can import and neither import another member nor are imported by one. */
  unlinked: number;
}

/** The three kinds of group that qualify for a directory. */
export type GroupKind = "first" | "second" | "third";

/** The verdict on a group of modules: the kinds it qualifies as, its consumer and its counts. */
export interface GroupVerdict {
  kinds: GroupKind[];
  consumer: string | undefined;
  counts: GroupCounts;
}

export interface DirectoryReport extends GroupVerdict {
  dir: string;
  members: number;
}

/**
 * Whether two or more directories import `module`, which makes it shared project-wide.
 *
 * @param importers - The modules importing the candidate.
 * @returns Whether those importers sit in two or more distinct directories.
 */
export function isHub(importers: Iterable<string>): boolean {
  return new Set([...importers].map(parentDir)).size >= 2;
}

/**
 * Whether `importers`, all outside a group, share the module they import project-wide: they come
 * to two or more, counting each directory once, but each importer on its own when it sits directly
 * in `holder` or in a directory containing it. Those loose modules surround the group without
 * forming one, so two of them share a module the way two directories do.
 *
 * @param importers - The modules outside the group that import the candidate.
 * @param holder - The directory that holds the group's directory.
 * @returns Whether the importers count as two or more.
 */
export function isSharedOutside(importers: Iterable<string>, holder: string): boolean {
  const units = new Set(
    [...importers].map((importer) => {
      const dir = parentDir(importer);
      return dir === holder || isUnder(holder, dir) ? importer : dir;
    }),
  );
  return units.size >= 2;
}

/**
 * Counts the imports that bind a group of modules to each other and to the rest of the project.
 *
 * @param members - The modules of the group.
 * @param importersOf - The importers of every module.
 * @param holder - The directory that holds the group's directory.
 * @returns `among` counts imports between members; `out` counts imports from members to modules
 *   outside the group, leaving out the modules `isSharedOutside` holds for;
 *   `onlyMembers` counts members imported only by other members; `consumers` is the sorted outside
 *   importers of members; `enteredFromOutside` is the members an outsider imports; `unlinked`
 *   counts the members that can import and share no import with another member.
 */
export function countGroup(
  members: ReadonlySet<string>,
  importersOf: ImportersOf,
  holder: string,
): GroupCounts {
  let among = 0;
  let out = 0;
  let onlyMembers = 0;
  const consumers = new Set<string>();
  const enteredFromOutside = new Set<string>();
  const linked = new Set<string>();

  for (const [target, importers] of importersOf) {
    const memberImporters = [...importers].filter((importer) => members.has(importer));
    const outsideImporters = [...importers].filter((importer) => !members.has(importer));
    if (members.has(target)) {
      among += memberImporters.length;
      for (const member of memberImporters.length > 0 ? [target, ...memberImporters] : []) {
        linked.add(member);
      }
      for (const importer of outsideImporters) {
        consumers.add(importer);
      }
      if (outsideImporters.length > 0) {
        enteredFromOutside.add(target);
      } else if (memberImporters.length > 0) {
        onlyMembers += 1;
      }
    } else if (memberImporters.length > 0 && !isSharedOutside(outsideImporters, holder)) {
      // A module shared project-wide is no sign that this group leans on the rest of the project.
      out += memberImporters.length;
    }
  }

  const unlinked = [...members].filter(
    (member) => isImporter(member) && !linked.has(member),
  ).length;
  return {
    among,
    out,
    onlyMembers,
    consumers: [...consumers].toSorted(),
    enteredFromOutside,
    unlinked,
  };
}

/**
 * The first-kind test: the group's members import each other more than they import the rest of the
 * project, and at least one member is imported only by other members.
 *
 * @param counts - The group's counts from `countGroup`.
 * @returns Whether `among` exceeds `out` and `onlyMembers` is at least one.
 */
export function meetsFirstKind(counts: GroupCounts): boolean {
  return counts.among > counts.out && counts.onlyMembers >= 1;
}

/**
 * The third-kind test: the group's members import each other more than they import the rest of
 * the project, and every member that can import shares an import with another member.
 *
 * @param counts - The group's counts from `countGroup`.
 * @returns Whether `among` exceeds `out` and `unlinked` is zero.
 */
export function meetsThirdKind(counts: GroupCounts): boolean {
  return counts.among > counts.out && counts.unlinked === 0;
}

/**
 * Whether `members` hold a module shared project-wide (`isSharedOutside`) while a module that
 * stays in that module's current directory, outside the group, imports it too. Taking such a
 * module in turns its imports into the group's own although its neighbours still share it, so the
 * group stands as neither the first nor the third kind. Only a group that would move is asked
 * this: an existing directory judged as it stands takes nothing in, even when a member's current
 * directory lies outside it, as for a Go package, whose path is the directory itself.
 *
 * @param members - The modules of the group.
 * @param importersOf - The importers of every module.
 * @param holder - The directory that holds the group's directory.
 * @returns Whether some member is such a shared module.
 */
function swallowsSharedModule(
  members: ReadonlySet<string>,
  importersOf: ImportersOf,
  holder: string,
): boolean {
  return [...members].some((member) => {
    const outsideImporters = [...(importersOf.get(member) ?? [])].filter(
      (importer) => !members.has(importer),
    );
    const home = parentDir(member);
    return (
      isSharedOutside(outsideImporters, holder) &&
      outsideImporters.some((importer) => parentDir(importer) === home)
    );
  });
}

/**
 * Judges the modules within `dir` as one group, as they stand: nothing moves, so the first kind is
 * never withheld for a shared member.
 *
 * @param dir - The directory to judge.
 * @param modules - Every module of the project; those within `dir` form the group.
 * @param importersOf - The importers of every module.
 * @returns The directory's report.
 */
export function judgeDirectory(
  dir: string,
  modules: string[],
  importersOf: ImportersOf,
): DirectoryReport {
  const members = new Set(modules.filter((module) => isWithin(module, dir)));
  return judgeMembers(dir, members, importersOf, () => true);
}

/**
 * The one consumer of `target`, a module or a group's directory, among the modules importing it.
 * A directory consumer takes everything under it, so it may be `target`'s own directory but never
 * one that holds `target` from above: there it would consume the rest of the project too.
 *
 * @param target - The module, or the directory of the group, being consumed.
 * @param importers - The modules importing `target` from outside it.
 * @returns The only importer; else the deepest directory every importer sits in, with a trailing
 *   `/`, when `target` does not sit strictly below it; else `undefined`.
 */
export function soleConsumer(target: string, importers: Iterable<string>): string | undefined {
  const sorted = [...importers].toSorted();
  if (sorted.length === 1) {
    return sorted[0];
  }
  const common = commonDir(sorted);
  return sorted.length > 1 && !isUnder(target, common) ? `${common}/` : undefined;
}

/**
 * The one consumer of a group in directory `dir`: its `soleConsumer`, or the one member everything
 * outside imports through.
 */
function groupConsumer(dir: string, counts: GroupCounts): string | undefined {
  const { consumers, enteredFromOutside } = counts;
  const consumer = soleConsumer(dir, consumers);
  if (consumer !== undefined) {
    return consumer;
  }
  const [entry] = enteredFromOutside;
  return enteredFromOutside.size === 1 ? entry : undefined;
}

/**
 * The verdict for `members` as the content of directory `dir`, wherever they sit today: the group
 * would move there.
 *
 * @param dir - The directory the members are judged as the content of.
 * @param members - The modules of the group.
 * @param importersOf - The importers of every module.
 * @returns The report with the group's kinds, consumer and counts. `kinds` is empty for a
 *   one-member group, and the first and third kinds are withheld when `swallowsSharedModule`
 *   holds.
 */
export function judgeGroup(
  dir: string,
  members: ReadonlySet<string>,
  importersOf: ImportersOf,
): DirectoryReport {
  return judgeMembers(
    dir,
    members,
    importersOf,
    () => !swallowsSharedModule(members, importersOf, parentDir(dir)),
  );
}

/**
 * The report for `members` as the content of `dir`. `keepsSharedModules` withholds the first and
 * third kinds, which rest on the members' own imports, when it returns false. The third kind is
 * reported only when the first is not met.
 */
function judgeMembers(
  dir: string,
  members: ReadonlySet<string>,
  importersOf: ImportersOf,
  keepsSharedModules: () => boolean,
): DirectoryReport {
  const counts = countGroup(members, importersOf, parentDir(dir));
  const kinds: GroupKind[] = [];
  let consumer: string | undefined;
  if (members.size > 1) {
    consumer = groupConsumer(dir, counts);
    const standsOnItsImports = keepsSharedModules();
    if (standsOnItsImports && meetsFirstKind(counts)) {
      kinds.push("first");
    }
    if (consumer !== undefined) {
      kinds.push("second");
    }
    if (standsOnItsImports && !meetsFirstKind(counts) && meetsThirdKind(counts)) {
      kinds.push("third");
    }
  }

  return { dir, kinds, consumer, members: members.size, counts };
}
