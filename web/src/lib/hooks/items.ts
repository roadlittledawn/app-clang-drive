"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ItemDetailsFragment, MetadataInput } from "@/gql/graphql";
import { gql } from "@/lib/api/graphql";
import { ItemQuery, MoveItemsMutation, RenameItemMutation, UpdateMetadataMutation, RetryProcessingMutation, SetSkipContentsMutation } from "@/lib/api/queries";

export type ItemDetails = ItemDetailsFragment;

export const itemKey = (id: string) => ["item", id] as const;

/** One item's details (R23). */
export function useItem(id: string | undefined) {
  return useQuery({
    queryKey: itemKey(id ?? ""),
    queryFn: () => gql(ItemQuery, { id: id! }).then((d) => d.item as ItemDetails),
    enabled: !!id,
    // While the processor has it, check back so text and thumbnails show up when they're ready.
    refetchInterval: (query) => (inProgress(query.state.data) && query.state.dataUpdateCount < 60 ? 4000 : false),
  });
}

const inProgress = (item: ItemDetails | undefined) => item?.processing?.status === "PENDING" || item?.processing?.status === "PROCESSING";

/** Processes a file again after it failed or got stuck (R51). */
export function useRetryProcessing() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => gql(RetryProcessingMutation, { id }).then((d) => d.retryProcessing as ItemDetails),
    onSuccess: (item) => client.setQueryData(itemKey(item.id), item),
  });
}

/** After a change: store the item's new details and refresh listings and search, which show it. */
function useItemsChanged() {
  const client = useQueryClient();
  return (changed: ItemDetails[]) => {
    for (const item of changed) client.setQueryData(itemKey(item.id), item);
    const drives = new Set(changed.map((i) => i.driveId));
    for (const d of drives) void client.invalidateQueries({ queryKey: ["folder", d] });
    void client.invalidateQueries({ queryKey: ["search"] });
    void client.invalidateQueries({ queryKey: ["recent"] });
  };
}

export function useRenameItem() {
  const changed = useItemsChanged();
  return useMutation({
    mutationFn: (v: { id: string; name: string }) => gql(RenameItemMutation, v).then((d) => d.renameItem as ItemDetails),
    onSuccess: (item) => changed([item]),
  });
}

export function useMoveItems() {
  const changed = useItemsChanged();
  return useMutation({
    mutationFn: (v: { ids: string[]; driveId: string; parentId: string | null }) =>
      gql(MoveItemsMutation, v).then((d) => d.moveItems as ItemDetails[]),
    onSuccess: changed,
  });
}

/** Turns "Don't read contents" on or off (R56). Listings and search change, since text and AI details go. */
export function useSetSkipContents() {
  const changed = useItemsChanged();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; skip: boolean }) => gql(SetSkipContentsMutation, v).then((d) => d.setSkipContents as ItemDetails),
    onSuccess: (item) => {
      changed([item]);
      // Everything inside changed too.
      void client.invalidateQueries({ queryKey: ["item"] });
    },
  });
}

export function useUpdateMetadata() {
  const changed = useItemsChanged();
  return useMutation({
    mutationFn: (v: { id: string; input: MetadataInput }) => gql(UpdateMetadataMutation, v).then((d) => d.updateMetadata as ItemDetails),
    onSuccess: (item) => changed([item]),
  });
}
