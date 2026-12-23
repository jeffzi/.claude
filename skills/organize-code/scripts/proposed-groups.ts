/** The missing groups resolved into one proposal in which no module sits in two groups. */

import type { MissingGroup } from "./missing-groups.ts";
import { commonDir, isWithin } from "./project.ts";
import type { ImportersOf } from "./project.ts";
import { judgeGroup } from "./verdicts.ts";

/** The graph a remainder is judged against. */
interface Graph {
  modules: string[];
  importersOf: ImportersOf;
}

/** `groups` with the larger first; groups of one size keep their order. */
function bySizeDescending(groups: MissingGroup[]): MissingGroup[] {
  return groups.toSorted((a, b) => b.members.length - a.members.length);
}

/**
 * A directory beside `members` that holds no module yet, so a group judged in it sits in a
 * directory of its own: a consumer directory that already exists can never hold it.
 */
function newDirFor(members: string[], modules: string[]): string {
  const base = commonDir(members);
  const at = (name: string): string => (base === "" ? name : `${base}/${name}`);
  let dir = at("proposed");
  for (let suffix = 2; modules.some((module) => isWithin(module, dir)); suffix += 1) {
    dir = at(`proposed-${suffix}`);
  }
  return dir;
}

/**
 * `group` without the modules `held` already holds. A group that loses none stays as listed; one
 * that loses some is judged again, as if what remains sat in a directory of its own.
 *
 * @returns The group as kept, or `undefined` when fewer than two members remain or the remainder
 *   no longer qualifies for a directory.
 */
function withoutHeld(
  group: MissingGroup,
  held: ReadonlySet<string>,
  graph: Graph,
): MissingGroup | undefined {
  const members = group.members.filter((member) => !held.has(member));
  if (members.length === group.members.length) {
    return group;
  }
  if (members.length < 2) {
    return undefined;
  }
  const { kinds, consumer, counts } = judgeGroup(
    newDirFor(members, graph.modules),
    new Set(members),
    graph.importersOf,
  );
  return kinds.length > 0 ? { members, kinds, consumer, counts } : undefined;
}

/**
 * Resolves the missing groups into a set where no module appears twice. Groups of the first kind
 * are kept whole, the larger first when two overlap. Each group of the second kind then loses the
 * modules a kept group holds; the larger is kept first, and a remainder is kept only when it still
 * qualifies with two or more members.
 *
 * @param missing - The missing groups, in report order: it breaks ties between groups of one size.
 * @param modules - Every module of the project.
 * @param importersOf - The importers of every module.
 * @returns The groups to propose, each with the verdict and counts it has as kept.
 */
export function proposedGroups(
  missing: MissingGroup[],
  modules: string[],
  importersOf: ImportersOf,
): MissingGroup[] {
  const graph = { modules, importersOf };
  const kept: MissingGroup[] = [];
  const held = new Set<string>();
  const keep = (group: MissingGroup): void => {
    kept.push(group);
    for (const member of group.members) {
      held.add(member);
    }
  };

  const firstKind = missing.filter((group) => group.kinds.includes("first"));
  for (const group of bySizeDescending(firstKind)) {
    if (group.members.every((member) => !held.has(member))) {
      keep(group);
    }
  }
  const remainders = missing
    .filter((group) => !group.kinds.includes("first"))
    .map((group) => withoutHeld(group, held, graph))
    .filter((group): group is MissingGroup => group !== undefined);
  for (const group of bySizeDescending(remainders)) {
    const rest = withoutHeld(group, held, graph);
    if (rest !== undefined) {
      keep(rest);
    }
  }
  return kept;
}

/**
 * The proposed groups a group built by hand swallows: those it holds whole while also holding a
 * module outside them. A group equal to a proposed group, or holding only part of one, swallows
 * nothing. A proposed group's consumer module is not outside it: rule 7 lets the consumer sit
 * inside a group of the second kind. A directory consumer ends in `/`, so it never matches a
 * member.
 *
 * @param members - The members of the group built by hand.
 * @param proposed - The proposed groups, as `proposedGroups` returns them.
 * @returns Each swallowed proposed group, in the order of `proposed`.
 */
export function swallowedGroups(
  members: ReadonlySet<string>,
  proposed: MissingGroup[],
): MissingGroup[] {
  return proposed.filter((group) => {
    const inside = new Set(group.members);
    const holdsOutsideModule = [...members].some(
      (member) => !inside.has(member) && member !== group.consumer,
    );
    return holdsOutsideModule && group.members.every((member) => members.has(member));
  });
}
