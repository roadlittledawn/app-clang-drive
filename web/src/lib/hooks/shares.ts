"use client";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ShareEntryFragment, ShareRole } from "@/gql/graphql";
import { gql } from "@/lib/api/graphql";
import { ShareMutation, SharedWithMeQuery } from "@/lib/api/queries";
import type { Principal } from "./drives";
import { itemKey, type ItemDetails } from "./items";

export type ShareEntry = ShareEntryFragment;

/** Shares, changes a share's role, or (role null) stops sharing; the item's details pick up the new list. */
export function useShare(itemId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { user: Principal; role: ShareRole | null }) => gql(ShareMutation, { itemId, user: v.user, role: v.role }).then((d) => d.share),
    onSuccess: (shares) => {
      client.setQueryData<ItemDetails>(itemKey(itemId), (item) => (item ? { ...item, shares } : item));
      void client.invalidateQueries({ queryKey: ["shared-with-me"] });
    },
  });
}

/** What others have shared with the user, newest first (R31). */
export function useSharedWithMe() {
  return useInfiniteQuery({
    queryKey: ["shared-with-me"],
    queryFn: ({ pageParam }) => gql(SharedWithMeQuery, { after: pageParam }).then((d) => d.sharedWithMe),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}
