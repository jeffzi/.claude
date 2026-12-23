/** Groups that qualify for a directory but have none, of the first and the second kind. */

import { commonDir, isUnder, isWithin, parentDir } from "./project.ts";
import type { ImportersOf } from "./project.ts";
import { countGroup, isHub, meetsFirstKind, soleConsumer } from "./verdicts.ts";
import type { GroupVerdict } from "./verdicts.ts";

export interface MissingGroup extends GroupVerdict {
  members: string[];
}

/** The modules a search may group, with their importers and the modules already placed. */
interface PlacedGraph {
  modules: string[];
  importersOf: ImportersOf;
  placed: ReadonlySet<string>;
}

interface SecondKindGroup {
  consumer: string;
  members: string[];
}

/**
 * The directories above `consumer` that also import `module` through it: each one up to (not
 * including) the first that holds `module`.
 */
function consumerScopes(module: string, consumer: string): string[] {
  const scopes: string[] = [];
  let dir = parentDir(consumer.endsWith("/") ? consumer.slice(0, -1) : consumer);
  while (dir !== "" && !isUnder(module, dir)) {
    scopes.push(`${dir}/`);
    dir = parentDir(dir);
  }
  return scopes;
}

/**
 * Groups of the second kind: for each consumer and directory, the modules of that directory
 * nothing but the consumer imports, closed over the modules only they and the consumer import,
 * when that comes to two or more; modules of standing directories left out. A directory consumer
 * takes every module whose importers all sit under it; the most specific consumer names a group
 * that several consumers share.
 */
function secondKindGroups(
  modules: string[],
  importersOf: ImportersOf,
  placed: ReadonlySet<string>,
): Map<string, SecondKindGroup> {
  const membersOf = new Map<string, string[]>();
  for (const module of modules.filter((candidate) => !placed.has(candidate))) {
    const importers = importersOf.get(module);
    const consumer = importers === undefined ? undefined : soleConsumer(module, importers);
    if (consumer === undefined) {
      continue;
    }
    for (const scope of [consumer, ...consumerScopes(module, consumer)]) {
      const members = membersOf.get(scope) ?? [];
      members.push(module);
      membersOf.set(scope, members);
    }
  }

  const groups = new Map<string, SecondKindGroup>();
  // Deepest consumers first, modules before the directories that hold them, so a group several
  // consumers share keeps the most specific one.
  const bySpecificity = [...membersOf.keys()].toSorted(bySpecificityOrder);
  for (const consumer of bySpecificity) {
    for (const direct of byParentDir(membersOf.get(consumer) ?? [])) {
      const members = closeGroup(consumer, direct, { modules, importersOf, placed });
      if (members.length < 2) {
        continue;
      }
      const key = members.join(",");
      if (!groups.has(key)) {
        groups.set(key, { consumer, members });
      }
    }
  }
  return groups;
}

/** Modules before directories, deeper before shallower, then by name. */
function bySpecificityOrder(a: string, b: string): number {
  const byKind = Number(a.endsWith("/")) - Number(b.endsWith("/"));
  if (byKind !== 0) {
    return byKind;
  }
  const byDepth = b.split("/").length - a.split("/").length;
  return byDepth === 0 ? a.localeCompare(b) : byDepth;
}

/**
 * `members` plus every module of their directory that only `consumer` and the group import,
 * repeated until nothing joins, sorted.
 */
function closeGroup(consumer: string, members: string[], graph: PlacedGraph): string[] {
  const { modules, importersOf, placed } = graph;
  const group = new Set(members);
  const dir = parentDir(members[0] ?? "");
  const consumerDir = consumer.endsWith("/") ? consumer.slice(0, -1) : undefined;
  const isConsumer = (importer: string): boolean =>
    consumerDir === undefined ? importer === consumer : isUnder(importer, consumerDir);
  const candidates = modules.filter((module) => !placed.has(module) && parentDir(module) === dir);
  for (let grew = true; grew;) {
    grew = false;
    for (const module of candidates) {
      const importers = [...(importersOf.get(module) ?? [])];
      if (
        !group.has(module) &&
        importers.some((importer) => group.has(importer)) &&
        importers.every((importer) => group.has(importer) || isConsumer(importer))
      ) {
        group.add(module);
        grew = true;
      }
    }
  }
  return [...group].toSorted();
}

/** `modules` split by parent directory, each part sorted. */
function byParentDir(modules: string[]): string[][] {
  const parts = new Map<string, string[]>();
  for (const module of modules) {
    const part = parts.get(parentDir(module)) ?? [];
    part.push(module);
    parts.set(parentDir(module), part);
  }
  return [...parts.values()].map((part) => part.toSorted());
}

/**
 * The hubs that join `cluster`: each one of the cluster's directory whose importers there are all
 * members, or, when nothing there imports it, that imports a member itself (the way the rest of
 * the project reaches the cluster). Its other importers sit in other directories, so moving it in
 * with the cluster changes nothing for them.
 */
function joiningHubs(
  cluster: ReadonlySet<string>,
  hubs: string[],
  importersOf: ImportersOf,
): string[] {
  const [first] = cluster;
  const dir = first === undefined ? "" : parentDir(first);
  return hubs.filter((hub) => {
    if (parentDir(hub) !== dir) {
      return false;
    }
    const inside = [...(importersOf.get(hub) ?? [])].filter(
      (importer) => parentDir(importer) === dir,
    );
    if (inside.length > 0) {
      return inside.every((importer) => cluster.has(importer));
    }
    return [...cluster].some((member) => importersOf.get(member)?.has(hub) ?? false);
  });
}

/**
 * The connected clusters of `nodes`, two nodes being linked when one imports the other from the
 * same directory. Clusters come in the order of their smallest node.
 */
function connectedClusters(nodes: ReadonlySet<string>, importersOf: ImportersOf): string[][] {
  const neighbours = new Map<string, Set<string>>(
    [...nodes].map((node) => [node, new Set<string>()]),
  );
  for (const [target, importers] of importersOf) {
    for (const importer of importers) {
      if (nodes.has(target) && nodes.has(importer) && parentDir(target) === parentDir(importer)) {
        neighbours.get(target)?.add(importer);
        neighbours.get(importer)?.add(target);
      }
    }
  }

  const clusters: string[][] = [];
  const seen = new Set<string>();
  for (const start of [...nodes].toSorted()) {
    if (seen.has(start)) {
      continue;
    }
    const cluster: string[] = [];
    const queue = [start];
    seen.add(start);
    for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
      cluster.push(node);
      const unseen = [...(neighbours.get(node) ?? [])].filter((neighbour) => !seen.has(neighbour));
      for (const neighbour of unseen) {
        seen.add(neighbour);
        queue.push(neighbour);
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

/**
 * Groups of the first kind: connected clusters of the import graph within one directory, that
 * import one another more than the rest of the project. The graph leaves out modules of standing
 * directories, modules nothing imports (entry files and registrars: consumers, never members),
 * and hubs; a hub then joins a cluster as `joiningHubs` decides.
 */
function firstKindGroups(
  modules: string[],
  importersOf: ImportersOf,
  placed: ReadonlySet<string>,
): string[][] {
  const imported = modules.filter(
    (module) => !placed.has(module) && (importersOf.get(module)?.size ?? 0) > 0,
  );
  const hubs = imported.filter((module) => isHub(importersOf.get(module) ?? []));
  const nodes = new Set(imported.filter((module) => !hubs.includes(module)));

  const groups: string[][] = [];
  for (const cluster of connectedClusters(nodes, importersOf)) {
    const members = new Set(cluster);
    for (const hub of joiningHubs(members, hubs, importersOf)) {
      members.add(hub);
    }
    const counts = countGroup(members, importersOf, commonDir([...members]));
    if (members.size >= 2 && meetsFirstKind(counts)) {
      groups.push([...members].toSorted());
    }
  }
  return groups;
}

/**
 * The groups that qualify for a directory and have none: every group of the first or second kind
 * whose members share one directory and belong to no directory that stands.
 *
 * @param modules - Every module of the project.
 * @param importersOf - The importers of every module.
 * @param standing - The directories that qualify today; their modules are already placed.
 * @returns Each missing group once, with every kind it qualifies as.
 */
export function missingGroups(
  modules: string[],
  importersOf: ImportersOf,
  standing: string[],
): MissingGroup[] {
  const placed = new Set(modules.filter((module) => standing.some((dir) => isWithin(module, dir))));
  const groups = new Map<string, MissingGroup>();
  const groupFor = (members: string[]): MissingGroup => {
    const key = members.join(",");
    const group = groups.get(key) ?? {
      members,
      kinds: [],
      consumer: undefined,
      counts: countGroup(new Set(members), importersOf, commonDir(members)),
    };
    groups.set(key, group);
    return group;
  };

  for (const members of firstKindGroups(modules, importersOf, placed)) {
    groupFor(members).kinds.push("first");
  }
  for (const { consumer, members } of secondKindGroups(modules, importersOf, placed).values()) {
    const group = groupFor(members);
    group.kinds.push("second");
    group.consumer = consumer;
  }
  return [...groups.values()];
}
