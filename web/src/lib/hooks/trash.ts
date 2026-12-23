"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { TrashEntryFragment } from "@/gql/graphql";
import { gql } from "@/lib/api/graphql";
import {
  DeleteDriveMutation,
  DeleteForeverMutation,
  DeletedDrivesQuery,
  RestoreDriveMutation,
  RestoreItemsMutation,
  TrashItemsMutation,
  TrashQuery,
} from "@/lib/api/queries";
import { drivesKey } from "./drives";
import { itemKey } from "./items";

export type TrashEntry = TrashEntryFragment;

export const trashKey = (driveId: string) => ["trash", driveId] as const;
const deletedDrivesKey = ["deleted-drives"] as const;

/** Everything that lists items: a trash or restore changes what each one shows. */
function refreshListings(client: QueryClient, driveId: string) {
  for (const key of [["folder", driveId], trashKey(driveId), ["search"], ["shared-with-me"], ["recent"]]) {
    void client.invalidateQueries({ queryKey: key });
  }
}

/** A drive's trash: what people trashed, most recent first (R24). */
export function useTrash(driveId: string | undefined) {
  return useInfiniteQuery({
    queryKey: trashKey(driveId ?? ""),
    queryFn: ({ pageParam }) => gql(TrashQuery, { driveId: driveId!, after: pageParam }).then((d) => d.trash),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: !!driveId,
  });
}

/** Shared drives the user manages that were deleted and can still be restored (R9). */
export function useDeletedDrives() {
  return useQuery({ queryKey: deletedDrivesKey, queryFn: () => gql(DeletedDrivesQuery).then((d) => d.deletedDrives) });
}

export function useTrashItems(driveId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => gql(TrashItemsMutation, { ids }).then((d) => d.trashItems),
    onSuccess: (_n, ids) => {
      for (const id of ids) client.removeQueries({ queryKey: itemKey(id) });
      refreshListings(client, driveId);
    },
  });
}

export function useRestoreItems(driveId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => gql(RestoreItemsMutation, { ids }).then((d) => d.restoreItems),
    onSuccess: () => refreshListings(client, driveId),
  });
}

export function useDeleteForever(driveId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => gql(DeleteForeverMutation, { ids }).then((d) => d.deleteForever),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: trashKey(driveId) });
      // Storage totals shrink.
      void client.invalidateQueries({ queryKey: ["storage"] });
    },
  });
}

export function useDeleteDrive() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => gql(DeleteDriveMutation, { id }).then((d) => d.deleteDrive),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: drivesKey });
      void client.invalidateQueries({ queryKey: deletedDrivesKey });
      void client.invalidateQueries({ queryKey: ["storage"] });
      void client.invalidateQueries({ queryKey: ["recent"] });
    },
  });
}

export function useRestoreDrive() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => gql(RestoreDriveMutation, { id }).then((d) => d.restoreDrive),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: drivesKey });
      void client.invalidateQueries({ queryKey: deletedDrivesKey });
      void client.invalidateQueries({ queryKey: ["storage"] });
      void client.invalidateQueries({ queryKey: ["recent"] });
    },
  });
}

/** "Deleted for good in 12 days" (R26): whole days left before purgesAt, never below zero. */
export function daysLeft(purgesAt: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((new Date(purgesAt).getTime() - now.getTime()) / 86_400_000));
}

export function daysLeftLabel(purgesAt: string, now: Date = new Date()): string {
  const days = daysLeft(purgesAt, now);
  if (days === 0) return "Deleted for good today";
  return days === 1 ? "1 day left" : `${days} days left`;
}
