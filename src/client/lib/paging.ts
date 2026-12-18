import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { PAGE_SIZE } from "../components/ui";
import { api } from "./api";

/** One page of a list the server sends a part at a time; `next` asks for the part after it. */
export type Page<T> = { items: T[]; next: string | null };

/** The value as it was a moment ago, once typing has paused: a search goes to the server once, not per letter. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * A long list from the server, a page at a time. `path` already carries its own query (at least "?");
 * the page size and the cursor are added here. While a new search loads, the old rows stay on screen.
 * `itemsOf` picks the rows out of a page that names them other than `items`.
 */
export function useServerPages<T, P extends { next: string | null } = Page<T>>(
  key: unknown[],
  path: string,
  itemsOf: (page: P) => T[] = (page) => (page as unknown as Page<T>).items,
) {
  const sep = path.includes("?") ? "&" : "?";
  const query = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) =>
      api.get<P>(`${path}${sep}limit=${PAGE_SIZE}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    placeholderData: keepPreviousData,
  });
  return {
    items: query.data?.pages.flatMap(itemsOf) ?? [],
    /** The first page as it came, for anything else it carries (totals and the like). */
    first: query.data?.pages[0],
    isLoading: query.isLoading,
    isError: query.isError,
    /** A new search is loading while the old rows are still shown. */
    isStale: query.isPlaceholderData,
    hasMore: query.hasNextPage,
    busy: query.isFetchingNextPage,
    more: () => void query.fetchNextPage(),
  };
}
