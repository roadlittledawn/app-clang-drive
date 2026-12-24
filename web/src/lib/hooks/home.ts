"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { RecentQuery as RecentResult } from "@/gql/graphql";
import { gql } from "@/lib/api/graphql";
import { RecentQuery, StorageQuery } from "@/lib/api/queries";

export type RecentItem = RecentResult["recent"]["items"][number];
export const recentKey = (byMe: boolean) => ["recent", byMe] as const;
export const storageKey = ["storage"] as const;

/** Recently uploaded or changed files anywhere the user can reach (R36), optionally only theirs (R37). */
export function useRecent(byMe: boolean) {
  return useInfiniteQuery({
    queryKey: recentKey(byMe),
    queryFn: ({ pageParam }) => gql(RecentQuery, { byMe, after: pageParam }).then((d) => d.recent),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Storage used per drive and in total; admins also get every drive and the database (R39). */
export function useStorage() {
  return useQuery({ queryKey: storageKey, queryFn: () => gql(StorageQuery).then((d) => d.storage), staleTime: 60_000 });
}
