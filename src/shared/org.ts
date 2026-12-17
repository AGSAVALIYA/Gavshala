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
