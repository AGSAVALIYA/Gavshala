import { describe, expect, it } from "vitest";
import { orgTree } from "../src/shared/org";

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
