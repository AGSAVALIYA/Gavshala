import { eq } from "drizzle-orm";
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
