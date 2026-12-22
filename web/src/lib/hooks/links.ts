"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LinkEntryFragment } from "@/gql/graphql";
import { gql } from "@/lib/api/graphql";
import { CreateLinkMutation, RevokeLinkMutation } from "@/lib/api/queries";
import { itemKey, type ItemDetails } from "./items";

export type LinkEntry = LinkEntryFragment;

/** The address of a public link on this site. */
export const linkUrl = (token: string, origin = typeof window === "undefined" ? "" : window.location.origin) => `${origin}/s/${token}`;

/** Makes a public link (R32); the answer's token is the only time it can be read. */
export function useCreateLink(itemId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (expiresAt: Date) => gql(CreateLinkMutation, { itemId, expiresAt: expiresAt.toISOString() }).then((d) => d.createLink),
    onSuccess: ({ link }) =>
      client.setQueryData<ItemDetails>(itemKey(itemId), (item) => (item ? { ...item, links: [...item.links, link] } : item)),
  });
}

/** Turns a public link off (R33). */
export function useRevokeLink(itemId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => gql(RevokeLinkMutation, { id }).then((d) => d.revokeLink),
    onSuccess: (links) => client.setQueryData<ItemDetails>(itemKey(itemId), (item) => (item ? { ...item, links } : item)),
  });
}
