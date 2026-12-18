import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { api } from "../lib/api";
import type { Page } from "../lib/paging";
import { PAGE_SIZE, ShowMore } from "./ui";

// Every long list in the app is shown the same way:
//  - on a phone, as cards that load more by themselves as the person scrolls near the end
//    (the "show more" button stays, for anyone who would rather press it);
//  - on a computer, as a table with headers that sort, and pages with numbers.
// Both can be sorted; the chosen order is kept in the link, so "back" and a shared link keep it too.

export type SortDir = "asc" | "desc";
/** What a column holds decides the words for its order ("newest first", "A to Z"…) and how it first sorts. */
export type SortKind = "date" | "amount" | "count" | "number" | "text" | "group";
export type Sort = { key: string; dir: SortDir };

export type Column<T> = {
  key: string;
  label: string;
  /** What the table shows in this column. A column without it only offers an order (on the phone and computer alike). */
  cell?: (row: T) => ReactNode;
  /** The column can be sorted on. */
  sort?: SortKind;
  /** The value compared when the whole list is on the screen. Lists sorted by the server leave it out. */
  value?: (row: T) => string | number | null | undefined;
  /** Numbers and money line up on the right. */
  end?: boolean;
  /** Extra classes for the column's cells, such as a width. */
  className?: string;
};

/** Dates, money and counts start with the biggest (newest); words, numbers in a series (slip numbers) and groups from the start. */
export const firstDir = (kind: SortKind | undefined): SortDir => (kind === "text" || kind === "group" || kind === "number" ? "asc" : "desc");

const collator = new Intl.Collator(["gu", "en"], { numeric: true, sensitivity: "base" });

/**
 * The rows in the chosen order. Rows without a value go last either way; equal rows keep the order they came in.
 * `rank` puts some rows before others whatever the order (members who serve before those who left).
 */
export function sortRows<T>(rows: readonly T[], columns: Column<T>[], sort: Sort, rank?: (row: T) => number): T[] {
  const value = columns.find((c) => c.key === sort.key && c.sort)?.value;
  if (!value && !rank) return [...rows];
  const sign = sort.dir === "asc" ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: value?.(row), r: rank?.(row) ?? 0 }))
    .sort((a, b) => {
      if (a.r !== b.r) return a.r - b.r;
      const an = a.v === null || a.v === undefined || a.v === "";
      const bn = b.v === null || b.v === undefined || b.v === "";
      if (an || bn) return an === bn ? a.i - b.i : an ? 1 : -1;
      const d = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : collator.compare(String(a.v), String(b.v));
      return d === 0 ? a.i - b.i : sign * d;
    })
    .map((x) => x.row);
}

/** A sort read from a link, kept only if the list really offers it. */
export function readSort<T>(columns: Column<T>[], fallback: Sort, key: string | null, dir: string | null): Sort {
  const col = key ? columns.find((c) => c.key === key && c.sort) : undefined;
  if (!col) return fallback;
  return { key: col.key, dir: dir === "asc" || dir === "desc" ? dir : firstDir(col.sort) };
}

/** Which page numbers to show: the first, the last, the ones around this one, and a gap mark between. (Not "…": that means "still loading" to the tests and to readers.) */
export function pageWindow(page: number, pages: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) out.push(p);
    else if (out[out.length - 1] !== null) out.push(null);
  }
  return out;
}

// ---- Phone or computer

/**
 * True where a table fits. A screen with a side column leaves the list about half the width,
 * so a table needs a wider screen there than on a screen without one.
 */
export function useWide(withSide = true): boolean {
  const query = withSide ? "(min-width: 1280px)" : "(min-width: 1024px)";
  return useSyncExternalStore(
    useCallback(
      (changed) => {
        const m = window.matchMedia(query);
        m.addEventListener("change", changed);
        return () => m.removeEventListener("change", changed);
      },
      [query],
    ),
    () => window.matchMedia(query).matches,
  );
}

// ---- The order, kept in the link

/**
 * The link's search part as it is now. The router hands an update the values of its last render, so two quick
 * changes (a filter tapped, then a search typed) would let the second bring back what the first removed.
 */
function latestParams() {
  return new URLSearchParams(window.location.search);
}

/**
 * The link with one value changed (a month or a year picked), keeping the order and searches but starting
 * every list again from its first page.
 */
export function withParam(key: string, value: string) {
  const p = latestParams();
  p.set(key, value);
  for (const k of [...p.keys()]) if (k.endsWith("page")) p.delete(k);
  return p;
}

/** The list's order as `?sort=…&dir=…` (with a prefix when a screen has two lists); the usual order leaves the link clean. */
export function useSortParam<T>(columns: Column<T>[], fallback: Sort, name = ""): [Sort, (sort: Sort) => void] {
  const [params, setParams] = useSearchParams();
  const sort = readSort(columns, fallback, params.get(`${name}sort`), params.get(`${name}dir`));
  const set = useCallback(
    (next: Sort) =>
      setParams(
        () => {
          const p = latestParams();
          if (next.key === fallback.key && next.dir === fallback.dir) {
            p.delete(`${name}sort`);
            p.delete(`${name}dir`);
          } else {
            p.set(`${name}sort`, next.key);
            p.set(`${name}dir`, next.dir);
          }
          // A new order starts again from its first page.
          p.delete(`${name}page`);
          return p;
        },
        { replace: true },
      ),
    [setParams, name, fallback.key, fallback.dir],
  );
  return [sort, set];
}

/**
 * A search or filter kept in the link (`?q=…`), so going back to a list finds it as it was left.
 * Typing replaces the link rather than adding to the history, so "back" still leaves the screen.
 */
export function useParamState(name: string): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (value: string) =>
      setParams(
        () => {
          const p = latestParams();
          if (value) p.set(name, value);
          else p.delete(name);
          return p;
        },
        { replace: true },
      ),
    [setParams, name],
  );
  return [params.get(name) ?? "", set];
}

/** The page shown on a computer, kept in the link (`?page=3`) so coming back opens the same page. */
function usePageParam(name: string, resetKey: unknown): [number, (page: number) => void] {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get(`${name}page`))) || 1);
  const set = useCallback(
    (next: number) =>
      setParams(
        () => {
          const p = latestParams();
          if (next <= 1) p.delete(`${name}page`);
          else p.set(`${name}page`, String(next));
          return p;
        },
        { replace: true },
      ),
    [setParams, name],
  );
  // A new search or filter starts again from page 1.
  const seen = useRef(resetKey);
  useEffect(() => {
    if (seen.current === resetKey) return;
    seen.current = resetKey;
    set(1);
  }, [resetKey, set]);
  return [page, set];
}

export const PAGE_SIZES = [25, 50, 100] as const;
const SIZE_KEY = "gs_page_size";

/** Rows per page on a computer; the choice stays on this computer for every list. */
function usePageSize(): [number, (size: number) => void] {
  const [size, setSize] = useState(() => {
    const saved = Number(localStorage.getItem(SIZE_KEY));
    return (PAGE_SIZES as readonly number[]).includes(saved) ? saved : PAGE_SIZES[0];
  });
  const set = useCallback((next: number) => {
    setSize(next);
    localStorage.setItem(SIZE_KEY, String(next));
  }, []);
  return [size, set];
}

/**
 * How many cards a phone shows. It is remembered for this place in the history, so after opening
 * one card and coming back, the cards loaded before are there again (and the page can scroll back to it).
 */
function useShownCount(resetKey: unknown, name: string, size = PAGE_SIZE) {
  const { key } = useLocation();
  const store = `gs_shown:${key}:${name}`;
  const [count, setCount] = useState(() => {
    try {
      return Math.max(size, Number(sessionStorage.getItem(store)) || 0);
    } catch {
      return size;
    }
  });
  const [seen, setSeen] = useState(resetKey);
  if (seen !== resetKey) {
    setSeen(resetKey);
    setCount(size);
  }
  useEffect(() => {
    try {
      sessionStorage.setItem(store, String(count));
    } catch {
      // Private mode: the list simply starts from the top next time.
    }
  }, [store, count]);
  return { count, more: useCallback(() => setCount((c) => c + size), [size]) };
}

// ---- Loading more while scrolling

/** When the person last scrolled by hand (finger, wheel or keys). */
let scrolledAt = 0;
const BY_HAND_MS = 1200;
const SCROLL_KEYS = ["ArrowDown", "PageDown", "End", " ", "Spacebar"];
const onScrollByHand = new Set<() => void>();
let listening = false;

function listenForScrolling() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const mark = () => {
    scrolledAt = Date.now();
    for (const f of onScrollByHand) f();
  };
  window.addEventListener("wheel", mark, { passive: true });
  window.addEventListener("touchmove", mark, { passive: true });
  // Keys that scroll the page, but not a space typed into a search box.
  window.addEventListener("keydown", (e) => {
    const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]");
    if (!typing && SCROLL_KEYS.includes(e.key)) mark();
  });
  // A flick keeps the page moving after the finger is lifted; that still counts.
  window.addEventListener("scroll", () => Date.now() - scrolledAt < BY_HAND_MS && mark(), { passive: true });
}

/**
 * Loads the next lot when the end of the list comes near while the person scrolls. Only scrolling by
 * hand counts: a page that jumps back to where it was, or a list that is short, does not start loading on its own.
 * `token` changes when new rows have come; `active` is false while there is nothing more or it is already loading.
 * Returns the ref for a mark placed under the last row.
 */
export function useAutoMore(onMore: () => void, active: boolean, token: unknown) {
  const [mark, setMark] = useState<Element | null>(null);
  const near = useRef(false);
  const asked = useRef(false);
  const latest = useRef({ onMore, active });
  latest.current = { onMore, active };

  const tryMore = useCallback(() => {
    if (!near.current || asked.current || !latest.current.active) return;
    if (Date.now() - scrolledAt > BY_HAND_MS) return;
    asked.current = true;
    latest.current.onMore();
  }, []);

  useEffect(() => {
    if (!mark || typeof IntersectionObserver === "undefined") return;
    listenForScrolling();
    const seen = new IntersectionObserver(
      ([entry]) => {
        near.current = !!entry?.isIntersecting;
        tryMore();
      },
      // A screen's height ahead, so the next lot is usually there before the end is reached.
      { rootMargin: "0px 0px 100% 0px" },
    );
    seen.observe(mark);
    onScrollByHand.add(tryMore);
    return () => {
      seen.disconnect();
      onScrollByHand.delete(tryMore);
      near.current = false;
    };
  }, [mark, tryMore]);

  // New rows came (or loading ended): the next lot may be asked for again, and at once if the end is still near.
  useEffect(() => {
    asked.current = false;
    tryMore();
  }, [token, active, tryMore]);

  return setMark;
}

/**
 * Under a phone list: loads more on its own while scrolling, and the "show more" button for pressing.
 * `label` names the button where "show more" would not say enough (such as "show older").
 */
export function MoreRows({
  left,
  onMore,
  busy,
  token,
  label,
}: {
  left: number;
  onMore: () => void;
  busy?: boolean;
  token: unknown;
  label?: string;
}) {
  const { t } = useTranslation();
  const mark = useAutoMore(onMore, left > 0 && !busy, token);
  if (left <= 0) return null;
  return (
    <>
      <div ref={mark} aria-hidden className="h-px" data-testid="more-mark" />
      {label ? (
        <button
          type="button"
          onClick={onMore}
          disabled={busy}
          className="pressable mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-5 text-lg font-semibold disabled:opacity-60"
        >
          <ChevronDown className="size-6" aria-hidden />
          {busy ? t("common.loading") : label}
        </button>
      ) : (
        <ShowMore left={left} onMore={onMore} busy={busy} />
      )}
    </>
  );
}

// ---- Choosing the order on a phone

/** Every order a list offers, in words: two for each column that sorts. */
export function sortOptions<T>(columns: Column<T>[], t: (key: string, opts: { col: string }) => string) {
  return columns
    .filter((c) => c.sort)
    .flatMap((c) => {
      const first = firstDir(c.sort);
      const second: SortDir = first === "asc" ? "desc" : "asc";
      return [first, second].map((dir) => ({
        value: `${c.key}:${dir}`,
        label: t(`table.sort.${c.sort}.${dir}`, { col: c.label }),
      }));
    });
}

/** "Sort by" for a phone: the phone's own list of choices opens, big and easy to tap. */
export function SortChoice<T>({ columns, sort, onChange }: { columns: Column<T>[]; sort: Sort; onChange: (sort: Sort) => void }) {
  const { t } = useTranslation();
  const options = sortOptions(columns, (key, o) => t(key, o));
  if (options.length < 2) return null;
  return (
    <label className="relative flex min-w-0 items-center">
      <ArrowUpDown className="pointer-events-none absolute left-3 size-5 text-ink-soft" aria-hidden />
      <select
        aria-label={t("table.sortBy")}
        value={`${sort.key}:${sort.dir}`}
        onChange={(e) => {
          const [key = "", dir] = e.target.value.split(":");
          onChange({ key, dir: dir === "asc" ? "asc" : "desc" });
        }}
        className="block min-h-12 w-full min-w-0 truncate rounded-2xl border-2 border-line bg-card pl-10 pr-3 text-base font-semibold text-ink focus:border-brand focus:outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// ---- The table on a computer

/** Presses on a row open it, unless they were on a link or button of their own inside it. */
const onOwnControl = (e: MouseEvent | KeyboardEvent) => !!(e.target as HTMLElement).closest("a, button, input, select, label");

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  href,
  sort,
  onSort,
  dim,
  label,
  testId,
}: {
  columns: Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** Where a row opens (nothing: it does not open). The first column holds the link itself, so the keyboard reaches it too. */
  href?: (row: T) => string | undefined;
  sort: Sort;
  onSort: (sort: Sort) => void;
  /** Rows shown faded, such as cancelled ones. */
  dim?: (row: T) => boolean;
  label?: string;
  testId?: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const shown = columns.filter((c) => c.cell);
  const press = (col: Column<T>) =>
    onSort(sort.key === col.key ? { key: col.key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key: col.key, dir: firstDir(col.sort) });
  return (
    // `clip`, not `hidden` or `auto`: the headers can then stay in view under the top bar while the page scrolls.
    <div className="rounded-2xl border border-line bg-card [overflow-x:clip]">
      <table className="w-full border-collapse text-left" aria-label={label} data-testid={testId}>
        <thead>
          <tr>
            {shown.map((col) => {
              const on = sort.key === col.key;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={col.sort ? (on ? (sort.dir === "asc" ? "ascending" : "descending") : "none") : undefined}
                  className={`sticky top-[calc(4rem+14px)] z-[5] border-b-2 border-line bg-paper px-3 py-2 text-sm font-semibold text-ink-soft first:rounded-tl-2xl last:rounded-tr-2xl ${col.end ? "text-right" : ""} ${col.className ?? ""}`}
                >
                  {col.sort ? (
                    <button
                      type="button"
                      onClick={() => press(col)}
                      className={`-mx-1.5 inline-flex min-h-10 items-center gap-1 rounded-lg px-1.5 hover:bg-line/50 ${on ? "text-ink" : ""} ${col.end ? "flex-row-reverse" : ""}`}
                    >
                      {col.label}
                      {on ? (
                        sort.dir === "asc" ? (
                          <ArrowUp className="size-4 shrink-0" aria-hidden />
                        ) : (
                          <ArrowDown className="size-4 shrink-0" aria-hidden />
                        )
                      ) : (
                        <ArrowUpDown className="size-4 shrink-0 opacity-40" aria-hidden />
                      )}
                    </button>
                  ) : (
                    col.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const to = href?.(row);
            return (
              <tr
                key={rowKey(row)}
                onClick={to ? (e) => !onOwnControl(e) && navigate(to) : undefined}
                className={`border-b border-line last:border-b-0 ${to ? "cursor-pointer hover:bg-saffron/10" : ""} ${dim?.(row) ? "opacity-60" : ""}`}
              >
                {shown.map((col, i) => (
                  <td
                    key={col.key}
                    className={`px-3 py-2.5 align-top ${col.end ? "whitespace-nowrap text-right tabular-nums" : "break-words"} ${col.className ?? ""}`}
                  >
                    {i === 0 && to ? (
                      <Link to={to} className="font-semibold text-ink underline-offset-2 hover:underline">
                        {col.cell!(row)}
                      </Link>
                    ) : (
                      col.cell!(row)
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && <p className="px-4 py-6 text-center text-ink-soft">{t("table.none")}</p>}
    </div>
  );
}

/**
 * Pages under a table: "51–100 of 340", the page numbers, and how many rows a page holds.
 * When the server does not say how many there are, `more` says whether another page follows.
 */
export function Pager({
  page,
  pages,
  more = false,
  from,
  to,
  total,
  size,
  onPage,
  onSize,
  busy,
}: {
  page: number;
  pages: number;
  more?: boolean;
  from: number;
  to: number;
  total?: number;
  size: number;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  // Where the total is known, every page has a number, even those not fetched yet.
  if (total !== undefined) {
    pages = Math.max(pages, Math.ceil(total / size));
    more = false;
  }
  const hasNext = page < pages || more;
  const arrow =
    "flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card px-3 font-semibold hover:bg-paper disabled:opacity-40 disabled:hover:bg-card";
  return (
    <nav aria-label={t("table.pages")} className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="min-w-0 flex-1 text-ink-soft" aria-live="polite">
        {to === 0 ? t("table.none") : total === undefined ? t("table.showingSome", { from, to }) : t("table.showing", { from, to, total })}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={arrow} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="size-5" aria-hidden />
          {t("table.prev")}
        </button>
        {pageWindow(page, pages).map((p, i) =>
          p === null ? (
            <span key={`gap${i}`} className="px-1 text-ink-soft" aria-hidden>
              ⋯
            </span>
          ) : (
            <button
              key={p}
              type="button"
              aria-label={t("table.page", { page: p })}
              aria-current={p === page ? "page" : undefined}
              onClick={() => onPage(p)}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl border px-2 font-semibold tabular-nums ${
                p === page ? "border-brand bg-brand text-white" : "border-line bg-card hover:bg-paper"
              }`}
            >
              {p}
            </button>
          ),
        )}
        {more && (
          <span className="px-1 text-ink-soft" aria-hidden>
            ⋯
          </span>
        )}
        <button type="button" className={arrow} disabled={!hasNext || busy} onClick={() => onPage(page + 1)}>
          {busy ? t("common.loading") : t("table.next")}
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>
      <label className="flex items-center gap-2 text-ink-soft">
        {t("table.perPage")}
        <select
          value={size}
          onChange={(e) => onSize(Number(e.target.value))}
          className="min-h-11 rounded-xl border-2 border-line bg-card px-2 font-semibold text-ink focus:border-brand focus:outline-none"
        >
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </nav>
  );
}

// ---- A list held in full on the screen

/**
 * Sorting and paging for a list the screen already has in full: cards a lot at a time on a phone,
 * pages of a table on a computer. `resetKey` changes with the search or filter, which starts again at the top.
 */
export function useTable<T>(
  rows: readonly T[],
  opts: {
    columns: Column<T>[];
    sort: Sort;
    resetKey?: unknown;
    name?: string;
    side?: boolean;
    rank?: (row: T) => number;
    /** Several tables that share one order (groups of one list) still need a page each. */
    pageName?: string;
  },
) {
  const name = opts.name ?? "";
  const wide = useWide(opts.side ?? true);
  const [sort, setSort] = useSortParam(opts.columns, opts.sort, name);
  const sorted = sortRows(rows, opts.columns, sort, opts.rank);
  const reset = `${String(opts.resetKey ?? "")}|${sort.key}|${sort.dir}`;
  const shownCount = useShownCount(reset, opts.pageName ?? name);
  const [size, setSize] = usePageSize();
  const [asked, setPage] = usePageParam(opts.pageName ?? name, String(opts.resetKey ?? ""));
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const page = Math.min(asked, pages);
  const start = (page - 1) * size;
  return {
    columns: opts.columns,
    wide,
    sort,
    setSort,
    sorted,
    total: sorted.length,
    phone: {
      shown: sorted.slice(0, shownCount.count),
      left: Math.max(0, sorted.length - shownCount.count),
      more: shownCount.more,
      token: shownCount.count,
    },
    desk: {
      rows: sorted.slice(start, start + size),
      pager: {
        page,
        pages,
        from: sorted.length ? start + 1 : 0,
        to: Math.min(start + size, sorted.length),
        total: sorted.length,
        size,
        onPage: setPage,
        onSize: (n: number) => {
          setSize(n);
          setPage(1);
        },
      },
    },
  };
}

// ---- A list the server sends a page at a time

/**
 * Sorting and paging for a list the server sends in parts. `path` carries its own query (at least "?");
 * the order, the page size and the cursor are added here. A phone keeps adding parts under each other;
 * a computer shows one part per page, and the numbers of the pages already fetched.
 * `cursorOf` and `nextOf` are for a list whose pages do not end in `next` (the history).
 */
export function useServerTable<T, P = Page<T>>(
  key: unknown[],
  path: string,
  opts: {
    columns: Column<T>[];
    sort: Sort;
    name?: string;
    side?: boolean;
    itemsOf?: (page: P) => T[];
    nextOf?: (page: P, size: number, all: P[]) => string | null;
    cursorOf?: (cursor: string) => string;
    enabled?: boolean;
    /** How many come at a time on a phone. */
    phoneSize?: number;
  },
) {
  const name = opts.name ?? "";
  const wide = useWide(opts.side ?? true);
  const [sort, setSort] = useSortParam(opts.columns, opts.sort, name);
  const [chosen, setSize] = usePageSize();
  const size = wide ? chosen : (opts.phoneSize ?? PAGE_SIZE);
  const itemsOf = opts.itemsOf ?? ((p: P) => (p as unknown as Page<T>).items);
  const nextOf = opts.nextOf ?? ((p: P) => (p as unknown as Page<T>).next);
  const cursorOf = opts.cursorOf ?? ((c: string) => `cursor=${encodeURIComponent(c)}`);
  const sep = path.includes("?") ? (path.endsWith("?") ? "" : "&") : "?";
  const query = useInfiniteQuery({
    queryKey: [...key, sort.key, sort.dir, size],
    queryFn: ({ pageParam }) =>
      api.get<P>(`${path}${sep}sort=${sort.key}&dir=${sort.dir}&limit=${size}${pageParam ? `&${cursorOf(pageParam)}` : ""}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last, all) => nextOf(last, size, all),
    placeholderData: keepPreviousData,
    enabled: opts.enabled ?? true,
  });
  const loaded = query.data?.pages ?? [];
  const items = loaded.flatMap(itemsOf);
  const [asked, setPage] = usePageParam(name, path);
  // A page further on than what has come so far (an old link, or "next") is fetched part by part.
  const { hasNextPage, isFetching, fetchNextPage } = query;
  const want = wide && asked > loaded.length && hasNextPage && !isFetching;
  useEffect(() => {
    if (want) void fetchNextPage();
  }, [want, fetchNextPage]);
  const page = Math.max(1, Math.min(asked, loaded.length || 1));
  const rows = loaded[page - 1] ? itemsOf(loaded[page - 1]!) : [];
  const start = loaded.slice(0, page - 1).reduce((n, p) => n + itemsOf(p).length, 0);
  return {
    columns: opts.columns,
    wide,
    sort,
    setSort,
    items,
    /** The first page as it came, for totals it carries. */
    first: loaded[0],
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    /** A new search or order is loading while the old rows are still shown. */
    isStale: query.isPlaceholderData,
    phone: {
      shown: items,
      left: query.hasNextPage ? Infinity : 0,
      more: () => void query.fetchNextPage(),
      busy: query.isFetchingNextPage,
      token: items.length,
    },
    desk: {
      rows,
      pager: {
        page,
        pages: loaded.length,
        more: !!query.hasNextPage,
        from: rows.length ? start + 1 : 0,
        to: start + rows.length,
        size,
        busy: query.isFetchingNextPage,
        onPage: setPage,
        onSize: (n: number) => {
          setSize(n);
          setPage(1);
        },
      },
    },
  };
}

type View<T> = {
  columns: Column<T>[];
  wide: boolean;
  sort: Sort;
  setSort: (sort: Sort) => void;
  phone: { shown: T[]; left: number; more: () => void; busy?: boolean; token: unknown };
  desk: { rows: T[]; pager: Parameters<typeof Pager>[0] };
};

/**
 * Shows a list from useTable or useServerTable: a table with pages on a computer; on a phone the
 * order to choose, the cards (`card` gives each whole `<li>`), and more as the person scrolls.
 * `summary` (such as "12 members") sits at the top on a phone, beside the order.
 */
export function TableList<T>({
  view,
  rowKey,
  href,
  card,
  dim,
  label,
  summary,
  listClass = "space-y-2",
  testId,
  stale,
  head,
  noSort,
  moreLabel,
}: {
  view: View<T>;
  rowKey: (row: T) => string;
  href?: (row: T) => string | undefined;
  card: (row: T) => ReactElement;
  dim?: (row: T) => boolean;
  label?: string;
  summary?: ReactNode;
  listClass?: string;
  testId?: string;
  /** A new search or order is on its way: the rows shown are the old ones. */
  stale?: boolean;
  /** Rows at the top of the phone list that are not part of it, such as a total. */
  head?: ReactNode;
  /** The order is chosen elsewhere on the screen (one choice for several groups). */
  noSort?: boolean;
  /** Words for the phone's "show more" button, where those would not say enough. */
  moreLabel?: string;
}) {
  if (view.wide) {
    // An order with no column of its own cannot be picked from a header.
    const hidden = !noSort && view.columns.some((c) => c.sort && !c.cell);
    return (
      <div className={stale ? "opacity-60" : ""}>
        {(summary || hidden) && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            {summary && <div className="min-w-0 text-sm text-ink-soft">{summary}</div>}
            {hidden && (
              <div className="ml-auto max-w-full">
                <SortChoice columns={view.columns} sort={view.sort} onChange={view.setSort} />
              </div>
            )}
          </div>
        )}
        <DataTable
          columns={view.columns}
          rows={view.desk.rows}
          rowKey={rowKey}
          href={href}
          sort={view.sort}
          onSort={view.setSort}
          dim={dim}
          label={label}
          testId={testId && `${testId}-table`}
        />
        <Pager {...view.desk.pager} />
      </div>
    );
  }
  const options = noSort ? 0 : view.columns.filter((c) => c.sort).length;
  return (
    <>
      {(summary || options > 0) && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {summary && <div className="min-w-0 text-sm text-ink-soft">{summary}</div>}
          {options > 0 && (
            <div className={summary ? "ml-auto max-w-full" : "w-full"}>
              <SortChoice columns={view.columns} sort={view.sort} onChange={view.setSort} />
            </div>
          )}
        </div>
      )}
      <ul className={`${listClass} ${stale ? "opacity-60" : ""}`} data-testid={testId}>
        {head}
        {view.phone.shown.map(card)}
      </ul>
      <MoreRows left={view.phone.left} onMore={view.phone.more} busy={view.phone.busy} token={view.phone.token} label={moreLabel} />
    </>
  );
}
