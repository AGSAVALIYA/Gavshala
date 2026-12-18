/**
 * The organisation chart drawn from "works under". Only working members are
 * drawn. Someone under a member who has left, or under nobody, starts a tree of
 * their own. A loop in the data (A under B, B under A) would hide everyone in it,
 * so the loop is cut at its first member, who is then drawn at the top.
 */
export interface ChartPerson {
  id: string;
  reportsTo: string | null;
  isActive: boolean;
}

export interface OrgTree<P extends ChartPerson> {
  /** Who works under whom: boss id → the people under them. */
  under: Map<string, P[]>;
  /** People at the top with someone under them. */
  heads: P[];
  /** People with no one above them and no one under them. */
  alone: P[];
}

export function orgTree<P extends ChartPerson>(people: P[]): OrgTree<P> {
  const active = people.filter((p) => p.isActive);
  const byId = new Map(active.map((p) => [p.id, p]));
  const boss = new Map<string, string | null>(active.map((p) => [p.id, p.reportsTo && byId.has(p.reportsTo) ? p.reportsTo : null]));

  // Walk up from each person; coming back to someone already on the way up is a loop.
  for (const p of active) {
    const path: string[] = [];
    let at: string | null = p.id;
    while (at && !path.includes(at)) {
      path.push(at);
      at = boss.get(at) ?? null;
    }
    if (at) boss.set(at, null);
  }

  const under = new Map<string, P[]>();
  for (const p of active) {
    const b = boss.get(p.id);
    if (b) under.set(b, [...(under.get(b) ?? []), p]);
  }
  const top = active.filter((p) => !boss.get(p.id));
  return { under, heads: top.filter((p) => under.has(p.id)), alone: top.filter((p) => !under.has(p.id)) };
}

/**
 * How many people work under each person, counting everyone further down too, so a folded box can
 * say how big its branch is. Only people with someone under them are in the map.
 */
export function branchSizes<P extends ChartPerson>(tree: OrgTree<P>): Map<string, number> {
  const sizes = new Map<string, number>();
  // orgTree has already cut loops, but a guard keeps a bad map from walking forever.
  const size = (id: string, seen: Set<string>): number => {
    const known = sizes.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    seen.add(id);
    const below = tree.under.get(id) ?? [];
    const n = below.reduce((sum, p) => sum + 1 + size(p.id, seen), 0);
    if (below.length) sizes.set(id, n);
    return n;
  };
  for (const id of tree.under.keys()) size(id, new Set());
  return sizes;
}

/** The people above someone in the chart, from the top down (not the person themselves). */
export function pathTo<P extends ChartPerson>(tree: OrgTree<P>, id: string): string[] {
  const bossOf = new Map<string, string>();
  for (const [boss, list] of tree.under) for (const p of list) bossOf.set(p.id, boss);
  const path: string[] = [];
  let at = bossOf.get(id);
  while (at && !path.includes(at)) {
    path.unshift(at);
    at = bossOf.get(at);
  }
  return path;
}

/**
 * How many boxes stand side by side in a top-down drawing of this tree, with only the `open` branches
 * unfolded. Under each open box, the people with nobody under them share one column (stacked one below
 * the other), so a boss with many helpers stays narrow; everyone with people under them gets a column of
 * their own. The screen uses this to tell whether the drawing fits, or is better shown as an indented list.
 */
export function shownWidth<P extends ChartPerson>(tree: OrgTree<P>, open: ReadonlySet<string>, top: readonly P[] = tree.heads): number {
  const width = (id: string, seen: Set<string>): number => {
    const below = open.has(id) && !seen.has(id) ? (tree.under.get(id) ?? []) : [];
    if (!below.length) return 1;
    seen.add(id);
    const { leaves, branches } = splitLeaves(tree, below);
    return (leaves.length ? 1 : 0) + branches.reduce((sum, p) => sum + width(p.id, seen), 0);
  };
  return top.reduce((most, p) => Math.max(most, width(p.id, new Set())), 0);
}

/** The people under someone, split into those with nobody under them and those with people under them. */
export function splitLeaves<P extends ChartPerson>(tree: OrgTree<P>, below: readonly P[]): { leaves: P[]; branches: P[] } {
  return { leaves: below.filter((p) => !tree.under.has(p.id)), branches: below.filter((p) => tree.under.has(p.id)) };
}
