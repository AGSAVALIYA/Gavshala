import { eq, sql } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import { bankTxns, donations } from "../src/server/db/schema";
import {
  after,
  decodeCursor,
  DEFAULT_LIMIT,
  encodeCursor,
  MAX_LIMIT,
  numberWord,
  pageLimit,
  pageOf,
  rupeesWord,
  searchWhere,
  searchWords,
  sortOf,
  type SortWay,
} from "../src/server/paging";

const dialect = new SQLiteSyncDialect();
const toQuery = (s: Parameters<SQLiteSyncDialect["sqlToQuery"]>[0]) => dialect.sqlToQuery(s);

describe("page size", () => {
  it("takes what is asked, within bounds", () => {
    expect(pageLimit(undefined)).toBe(DEFAULT_LIMIT);
    expect(pageLimit("30")).toBe(30);
    expect(pageLimit("0")).toBe(DEFAULT_LIMIT);
    expect(pageLimit("-5")).toBe(DEFAULT_LIMIT);
    expect(pageLimit("abc")).toBe(DEFAULT_LIMIT);
    expect(pageLimit("100000")).toBe(MAX_LIMIT);
    expect(pageLimit("12.7")).toBe(12);
  });
});

describe("cursors", () => {
  it("come back as they went", () => {
    const values = ["2026-12-05", 1765000000000, "a1b2-c3"];
    expect(decodeCursor(encodeCursor(values), 3)).toEqual(values);
    // Safe in a link: no +, / or =.
    expect(encodeCursor(values)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(encodeCursor(["રમેશ", 1]), 2)).toEqual(["રમેશ", 1]);
  });

  it("start from the beginning when the cursor is missing, broken or of another list", () => {
    expect(decodeCursor(undefined, 2)).toBeNull();
    expect(decodeCursor("", 2)).toBeNull();
    expect(decodeCursor("not a cursor!", 2)).toBeNull();
    expect(decodeCursor(encodeCursor(["2026-12-05", 1]), 3)).toBeNull();
    expect(decodeCursor(btoa(JSON.stringify([{ a: 1 }, 2])), 2)).toBeNull();
    expect(decodeCursor(btoa(JSON.stringify({ 0: 1, length: 1 })), 1)).toBeNull();
  });

  it("ask for the rows after the last one, as bound values", () => {
    expect(after([donations.date], null)).toBeUndefined();
    const q = toQuery(after([donations.date, donations.createdAt, donations.id], ["2026-12-05", 99, "x"])!);
    expect(q.sql).toBe('("donations"."date", "donations"."created_at", "donations"."id") < (?, ?, ?)');
    expect(q.params).toEqual(["2026-12-05", 99, "x"]);
  });
});

describe("a page of rows", () => {
  const rows = [1, 2, 3, 4, 5].map((n) => ({ n }));
  it("says where the next page starts only when there is one", () => {
    const first = pageOf(rows, 4, (r) => [r.n]);
    expect(first.items).toHaveLength(4);
    expect(decodeCursor(first.next ?? undefined, 1)).toEqual([4]);
    expect(pageOf(rows, 5, (r) => [r.n]).next).toBeNull();
    expect(pageOf([], 5, () => [0])).toEqual({ items: [], next: null });
  });
});

describe("search", () => {
  it("reads the words typed, Gujarati digits included", () => {
    expect(searchWords(undefined)).toEqual([]);
    expect(searchWords("   ")).toEqual([]);
    expect(searchWords("  Ramesh   VIRDI ")).toEqual(["ramesh", "virdi"]);
    expect(searchWords("૫૦૦ રમેશ")).toEqual(["500", "રમેશ"]);
    expect(searchWords("a b c d e f g")).toHaveLength(5);
  });

  it("reads amounts and numbers", () => {
    expect(rupeesWord("500")).toBe(500_00);
    expect(rupeesWord("1,500")).toBe(1500_00);
    expect(rupeesWord("₹250.50")).toBe(250_50);
    expect(rupeesWord("abc")).toBeNull();
    expect(rupeesWord("12.345")).toBeNull();
    expect(numberWord("42")).toBe(42);
    expect(numberWord("4.2")).toBeNull();
  });

  it("needs every word somewhere, binds what was typed and treats % and _ as plain letters", () => {
    expect(searchWhere([], [donations.donorName])).toBeUndefined();
    const q = toQuery(searchWhere(["50%", "virdi"], [donations.donorName, donations.village])!);
    expect(q.sql).toContain('"donations"."donor_name" LIKE ? ESCAPE');
    expect(q.sql).toContain(" and ");
    expect(q.params).toEqual(["%50\\%%", "%50\\%%", "%virdi%", "%virdi%"]);
    // Nothing typed ever lands in the SQL text itself.
    expect(q.sql).not.toContain("virdi");
  });

  it("adds exact matches for a word, such as an amount", () => {
    const q = toQuery(
      searchWhere(["500"], [bankTxns.description], (w) => {
        const paise = rupeesWord(w);
        return paise === null ? [] : [eq(bankTxns.debitPaise, paise)];
      })!,
    );
    expect(q.params).toEqual(["%500%", 500_00]);
  });
});

describe("sorting a paged list", () => {
  type Row = { date: string; createdAt: number; id: string; amountPaise: number; donorName: string | null };
  const WAYS: Record<"date" | "amount" | "name", SortWay<Row>> = {
    date: { by: [donations.date, donations.createdAt, donations.id], key: (r) => [r.date, r.createdAt, r.id] },
    amount: { by: [donations.amountPaise, donations.id], key: (r) => [r.amountPaise, r.id] },
    name: { by: [sql`coalesce(${donations.donorName}, '')`, donations.id], key: (r) => [r.donorName ?? "", r.id] },
  };
  const row = (n: number, name: string | null = null): Row => ({ date: `2026-12-0${n}`, createdAt: n, id: `id${n}`, amountPaise: n * 100, donorName: name });

  it("takes only the ways the list allows, and only asc or desc", () => {
    expect(sortOf(WAYS, "date", {})).toMatchObject({ sort: "date", dir: "desc" });
    expect(sortOf(WAYS, "date", { sort: "amount", dir: "asc" })).toMatchObject({ sort: "amount", dir: "asc" });
    // A way asked for without a direction starts with the biggest.
    expect(sortOf(WAYS, "date", { sort: "amount" })).toMatchObject({ sort: "amount", dir: "desc" });
    // Anything else, even a real column or a property every object has, falls back to the usual order.
    for (const sort of ["amount_paise", "id; drop table donations", "__proto__", "toString", ""]) {
      expect(sortOf(WAYS, "date", { sort })).toMatchObject({ sort: "date", dir: "desc" });
    }
    expect(sortOf(WAYS, "date", { sort: "amount", dir: "sideways" })).toMatchObject({ sort: "amount", dir: "desc" });
    expect(sortOf(WAYS, "date", { dir: "asc" })).toMatchObject({ sort: "date", dir: "asc" });
    expect(sortOf(WAYS, "name", {}, "asc")).toMatchObject({ sort: "name", dir: "asc" });
  });

  it("orders by every column of the way, in the one direction", () => {
    const asc = sortOf(WAYS, "date", { sort: "amount", dir: "asc" });
    expect(asc.orderBy.map((o) => toQuery(o).sql)).toEqual(['"donations"."amount_paise" asc', '"donations"."id" asc']);
    const desc = sortOf(WAYS, "date", {});
    expect(desc.orderBy.map((o) => toQuery(o).sql)).toEqual([
      '"donations"."date" desc',
      '"donations"."created_at" desc',
      '"donations"."id" desc',
    ]);
  });

  it("carries the order in the cursor, with the sort values and the id that breaks ties", () => {
    const order = sortOf(WAYS, "date", { sort: "amount", dir: "asc" });
    const page = order.page([row(1), row(2), row(3)], 2);
    expect(page.items).toHaveLength(2);
    expect(decodeCursor(page.next ?? undefined, 3)).toEqual(["amount.asc", 200, "id2"]);
    const q = toQuery(order.after(page.next ?? undefined)!);
    // Smallest first: the next page holds the rows bigger than the last one.
    expect(q.sql).toBe('("donations"."amount_paise", "donations"."id") > (?, ?)');
    expect(q.params).toEqual([200, "id2"]);
    expect(toQuery(sortOf(WAYS, "date", { sort: "amount" }).after(encodeCursor(["amount.desc", 200, "id2"]))!).sql).toContain(") < (");
  });

  it("starts again from the top when a cursor was made for another order", () => {
    const byDate = sortOf(WAYS, "date", {});
    const cursor = byDate.page([row(1), row(2)], 1).next!;
    expect(byDate.after(cursor)).toBeDefined();
    // Same number of values, other sort: not used.
    expect(sortOf(WAYS, "date", { dir: "asc" }).after(cursor)).toBeUndefined();
    expect(sortOf(WAYS, "date", { sort: "amount" }).after(encodeCursor(["amount.asc", 100, "id1"]))).toBeUndefined();
    expect(sortOf(WAYS, "date", { sort: "amount" }).after(encodeCursor([100, "id1"]))).toBeUndefined();
    expect(byDate.after(undefined)).toBeUndefined();
    expect(byDate.after("garbage")).toBeUndefined();
  });

  it("gives a row without a name an empty one, as the database compares it", () => {
    const order = sortOf(WAYS, "date", { sort: "name", dir: "asc" });
    const page = order.page([row(1, null), row(2, "Ramesh")], 1);
    expect(decodeCursor(page.next ?? undefined, 3)).toEqual(["name.asc", "", "id1"]);
    expect(toQuery(order.after(page.next ?? undefined)!).sql).toBe(`(coalesce("donations"."donor_name", ''), "donations"."id") > (?, ?)`);
    expect(order.page([row(1)], 1).next).toBeNull();
  });
});
