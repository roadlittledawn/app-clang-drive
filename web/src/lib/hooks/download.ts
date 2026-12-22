"use client";

import { useQuery } from "@tanstack/react-query";
import { gql } from "@/lib/api/graphql";
import { DownloadUrlQuery } from "@/lib/api/queries";

/** A fresh link to a file's bytes (15 minutes). */
export const fetchDownloadUrl = (id: string, inline: boolean) => gql(DownloadUrlQuery, { id, inline }).then((d) => d.downloadUrl);

/**
 * Saves a file: the link answers with "attachment", so the browser downloads it and the page stays.
 * `click` is injectable for tests.
 */
export async function downloadFile(id: string, click: (url: string) => void = clickLink): Promise<void> {
  const { url } = await fetchDownloadUrl(id, false);
  click(url);
}

function clickLink(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
}

/** The preview link for a file. Refreshed before it expires; media players ask again if it lapses mid-play. */
export function usePreviewUrl(id: string | undefined) {
  return useQuery({
    queryKey: ["preview-url", id],
    queryFn: () => fetchDownloadUrl(id!, true),
    enabled: !!id,
    staleTime: 10 * 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
}
