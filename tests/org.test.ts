import { describe, expect, it } from "vitest";
import { branchSizes, orgTree, pathTo, shownWidth, splitLeaves } from "../src/shared/org";

const p = (id: string, reportsTo: string | null = null, isActive = true) => ({ id, reportsTo, isActive });
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe("the organisation chart", () => {
  it("draws who works under whom, with the rest apart", () => {
    const tree = orgTree([p("president"), p("manager", "president"), p("cowherd", "manager"), p("loner")]);
    expect(ids(tree.heads)).toEqual(["president"]);
    expect(ids(tree.under.get("president") ?? [])).toEqual(["manager"]);
    expect(ids(tree.under.get("manager") ?? [])).toEqual(["cowherd"]);
    expect(ids(tree.alone)).toEqual(["loner"]);
  });
  it("leaves out members who left, and puts those under them at the top", () => {
    const tree = orgTree([p("president"), p("old", "president", false), p("cowherd", "old")]);
    expect(ids(tree.heads)).toEqual([]);
    expect(ids(tree.alone)).toEqual(["president", "cowherd"]);
  });
  it("still shows everyone caught in a loop", () => {
    const tree = orgTree([p("a", "b"), p("b", "c"), p("c", "a"), p("d", "c")]);
    const drawn = new Set<string>();
    const walk = (id: string) => {
      if (drawn.has(id)) return;
      drawn.add(id);
      for (const x of tree.under.get(id) ?? []) walk(x.id);
    };
    for (const h of [...tree.heads, ...tree.alone]) walk(h.id);
    expect([...drawn].sort()).toEqual(["a", "b", "c", "d"]);
    expect(tree.heads).toHaveLength(1);
  });
  it("cuts someone written as working under themselves", () => {
    expect(ids(orgTree([p("a", "a")]).alone)).toEqual(["a"]);
  });
  it("treats a boss who is not on the list as nobody", () => {
    expect(ids(orgTree([p("a", "ghost")]).alone)).toEqual(["a"]);
  });
});

describe("folding the organisation chart", () => {
  // president → manager → cowherd 1, cowherd 2; president → treasurer
  const tree = orgTree([
    p("president"),
    p("manager", "president"),
    p("treasurer", "president"),
    p("cowherd1", "manager"),
    p("cowherd2", "manager"),
    p("loner"),
  ]);

  it("counts everyone in a branch, further down too", () => {
    const sizes = branchSizes(tree);
    expect(sizes.get("president")).toBe(4);
    expect(sizes.get("manager")).toBe(2);
    // Nobody under them: no number to show.
    expect(sizes.has("cowherd1")).toBe(false);
    expect(sizes.has("loner")).toBe(false);
  });

  it("finds the way down to someone, from the top", () => {
    expect(pathTo(tree, "cowherd2")).toEqual(["president", "manager"]);
    expect(pathTo(tree, "manager")).toEqual(["president"]);
    expect(pathTo(tree, "president")).toEqual([]);
    expect(pathTo(tree, "loner")).toEqual([]);
  });

  it("finds the way through a loop that was cut", () => {
    const looped = orgTree([p("a", "b"), p("b", "a"), p("c", "b")]);
    const top = looped.heads[0]!.id;
    const all = ["a", "b", "c"];
    for (const id of all) expect(pathTo(looped, id).every((x) => all.includes(x))).toBe(true);
    expect(pathTo(looped, top)).toEqual([]);
    expect(branchSizes(looped).get(top)).toBe(2);
  });

  it("says how wide the drawing is with only some branches open", () => {
    expect(shownWidth(tree, new Set())).toBe(1);
    // The treasurer (nobody under) gets a column; the manager (people under) another.
    expect(shownWidth(tree, new Set(["president"]))).toBe(2);
    // The two cowherds stack in one column under the manager, so it is no wider.
    expect(shownWidth(tree, new Set(["president", "manager"]))).toBe(2);
    // Opening a branch whose boss is folded away changes nothing.
    expect(shownWidth(tree, new Set(["manager"]))).toBe(1);
  });

  it("gives each boss with people under them a column, and all the others one shared column", () => {
    const wide = orgTree([p("top"), ...["a", "b", "c"].map((x) => p(x, "top")), p("d", "top"), p("d1", "d"), p("e", "top"), p("e1", "e")]);
    const { leaves, branches } = splitLeaves(wide, wide.under.get("top") ?? []);
    expect(ids(leaves)).toEqual(["a", "b", "c"]);
    expect(ids(branches)).toEqual(["d", "e"]);
    expect(shownWidth(wide, new Set(["top"]))).toBe(3);
    expect(shownWidth(wide, new Set(["top", "d", "e"]))).toBe(3);
  });
});
