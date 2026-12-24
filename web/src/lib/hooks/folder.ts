"use client";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { Sort } from "@/components/files/sort";
import { gql } from "@/lib/api/graphql";
import { CreateFolderMutation, CreateFolderPathMutation, FolderQuery } from "@/lib/api/queries";

export const folderKey = (driveId: string, folderId: string | undefined) => ["folder", driveId, folderId ?? "root"] as const;

/** A folder's contents, page by page (100 items each), in the given sort. */
export function useFolder(driveId: string, folderId: string | undefined, sort: Sort) {
  return useInfiniteQuery({
    queryKey: [...folderKey(driveId, folderId), sort.field, sort.direction],
    queryFn: ({ pageParam }) =>
      gql(FolderQuery, { driveId, id: folderId ?? null, sort, after: pageParam }).then((d) => d.folder),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useCreateFolder(driveId: string, parentId: string | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      gql(CreateFolderMutation, { driveId, parentId: parentId ?? null, name }).then((d) => d.createFolder),
    onSuccess: () => client.invalidateQueries({ queryKey: folderKey(driveId, parentId) }),
  });
}

/** Creates a folder upload's empty folders ("Trip/Day 2") under parentId, one path at a time. */
export function useCreateFolderPaths(driveId: string, parentId: string | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (paths: string[]) => {
      for (const path of paths) await gql(CreateFolderPathMutation, { driveId, parentId: parentId ?? null, path });
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["folder", driveId] }),
  });
}
