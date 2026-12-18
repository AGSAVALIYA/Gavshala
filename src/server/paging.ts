import { type AnyColumn, type SQL, and, or, sql } from "drizzle-orm";
import { asciiDigits } from "../shared/digits";

// Lists that grow without end (slips, statement lines, pay-backs, claims…) come a page at a time.
// A page ends with a cursor: the sort values of its last row. The next page starts just after it,
// so rows added meanwhile never push a row onto two pages or off both.

/** Rows in a page when the screen does not say. */
export const DEFAULT_LIMIT = 50;
/** The most rows one page may ask for. */
export const MAX_LIMIT = 200;
/** A search uses at most this many words, so it stays well inside D1's 100 values per statement. */
const MAX_WORDS = 5;

/** The page size asked for, kept between 1 and MAX_LIMIT. */
export function pageLimit(raw: string | undefined): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return DEFAULT_LIMIT;
  return Math.min(n, MAX_LIMIT);
}

type Key = string | number;

/** The sort values of a row, as a short text that can travel in a link. */
export function encodeCursor(values: Key[]): string {
  return btoa(unescape(encodeURIComponent(JSON.stringify(values)))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/** Reads a cursor back; anything that is not one (or has the wrong number of values) means "from the start". */
export function decodeCursor(raw: string | undefined, size: number): Key[] | null {
  if (!raw) return null;
  try {
    const text = decodeURIComponent(escape(atob(raw.replace(/-/g, "+").replace(/_/g, "/"))));
    const values: unknown = JSON.parse(text);
    if (!Array.isArray(values) || values.length !== size) return null;
    if (!values.every((v) => typeof v === "string" || (typeof v === "number" && Number.isFinite(v)))) return null;
    return values as Key[];
  } catch {
    return null;
  }
}

/** Rows that come after the cursor in a list sorted by these columns, each newest (largest) first. */
export function after(columns: AnyColumn[], cursor: Key[] | null): SQL | undefined {
  if (!cursor) return undefined;
  const cols = sql.join(columns.map((col) => sql`${col}`), sql`, `);
  const vals = sql.join(cursor.map((v) => sql`${v}`), sql`, `);
  return sql`(${cols}) < (${vals})`;
}

/** Fetch one row more than the page: if it came, there is a next page. */
export function pageOf<T>(rows: T[], limit: number, keyOf: (row: T) => Key[]): { items: T[]; next: string | null } {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items, next: rows.length > limit && last ? encodeCursor(keyOf(last)) : null };
}

/** The words typed in a search: Gujarati digits as 0-9, small letters, at most a few words. */
export function searchWords(raw: string | undefined): string[] {
  if (!raw) return [];
  return asciiDigits(raw)
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, MAX_WORDS);
}

/** A word that reads as an amount of rupees ("500", "1,500", "250.50"), in paise; otherwise null. */
export function rupeesWord(word: string): number | null {
  const plain = word.replace(/,/g, "").replace(/^₹/, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(plain)) return null;
  return Math.round(Number(plain) * 100);
}

/** A word that reads as a whole number (a slip number, say); otherwise null. */
export function numberWord(word: string): number | null {
  return /^\d{1,9}$/.test(word) ? Number(word) : null;
}

/** `LIKE` that takes the word as typed: % and _ in it are plain letters, not wildcards. */
export function contains(column: AnyColumn, word: string): SQL {
  const pattern = `%${word.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  return sql`${column} LIKE ${pattern} ESCAPE '\\'`;
}

/**
 * Every word must be found: in one of the text columns, or as one of the exact matches
 * `extra` gives for that word (an amount, a slip number…). No words: no condition.
 */
export function searchWhere(words: string[], columns: AnyColumn[], extra?: (word: string) => (SQL | undefined)[]): SQL | undefined {
  if (!words.length) return undefined;
  return and(...words.map((w) => or(...columns.map((col) => contains(col, w)), ...(extra?.(w) ?? []))));
}

// ---- Sorting a paged list
// A screen may ask for a list in another order (amount, name…) with `sort` and `dir`. Only the ways a
// route lists are allowed; anything else falls back to the usual order, so nothing typed into a link
// reaches the SQL. The cursor then carries the sort it was made for, and the values of every column
// the rows are compared on, ending in columns that tell any two rows apart (the id last).

export type Dir = "asc" | "desc";

/** One way a list may be sorted: the columns compared, in order, and how to read their values off a row. */
export type SortWay<R> = { by: (AnyColumn | SQL)[]; key: (row: R) => Key[] };

export type Sorted<R, K extends string = string> = {
  sort: K;
  dir: Dir;
  /** For `.orderBy(...)`. */
  orderBy: SQL[];
  /** The rows after this cursor in this order; nothing when the cursor is missing or was made for another order. */
  after: (cursor: string | undefined) => SQL | undefined;
  /** The page and the cursor of the next one (the rows were read with one extra, as with pageOf). */
  page: (rows: R[], limit: number) => { items: R[]; next: string | null };
};

/**
 * The order a list was asked for, checked against the ways it allows. `fallback` is the usual
 * order and `dir` its usual direction; a way asked for without a direction is sorted biggest first.
 */
export function sortOf<R, K extends string>(
  ways: Record<K, SortWay<R>>,
  fallback: K,
  raw: { sort?: string; dir?: string },
  fallbackDir: Dir = "desc",
): Sorted<R, K> {
  const asked = raw.sort && Object.hasOwn(ways, raw.sort) ? (raw.sort as K) : null;
  const sort = asked ?? fallback;
  const dir: Dir = raw.dir === "asc" || raw.dir === "desc" ? raw.dir : asked ? "desc" : fallbackDir;
  const way = ways[sort];
  const tag = `${sort}.${dir}`;
  return {
    sort,
    dir,
    orderBy: way.by.map((col) => (dir === "asc" ? sql`${col} asc` : sql`${col} desc`)),
    after: (raw) => {
      const values = decodeCursor(raw, way.by.length + 1);
      if (!values || values[0] !== tag) return undefined;
      const cols = sql.join(way.by.map((col) => sql`${col}`), sql`, `);
      const vals = sql.join(values.slice(1).map((v) => sql`${v}`), sql`, `);
      return dir === "asc" ? sql`(${cols}) > (${vals})` : sql`(${cols}) < (${vals})`;
    },
    page: (rows, limit) => pageOf(rows, limit, (row) => [tag, ...way.key(row)]),
  };
}
