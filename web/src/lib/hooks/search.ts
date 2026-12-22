"use client";

import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { gql } from "@/lib/api/graphql";
import { SearchQuery } from "@/lib/api/queries";

/** Search results page by page. Keeps showing the last results while the next query loads. */
export function useSearch(q: string) {
  const query = q.trim();
  return useInfiniteQuery({
    queryKey: ["search", query],
    queryFn: ({ pageParam }) => gql(SearchQuery, { q: query, after: pageParam }).then((d) => d.search),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: query.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}
