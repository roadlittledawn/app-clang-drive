"use client";

import { useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { gql } from "@/lib/api/graphql";
import { DownloadUrlQuery } from "@/lib/api/queries";

export interface SignedUrl {
  url: string;
  expiresAt: string;
  inline: boolean;
  contentType: string;
}

/** Where file links come from: the signed-in API, or a public link (R34). */
export interface FileSource {
  /** Distinguishes the source's cached links. */
  key: string;
  url: (id: string, inline: boolean) => Promise<SignedUrl>;
}

/** A fresh link to a file's bytes (15 minutes). */
export const fetchDownloadUrl = (id: string, inline: boolean): Promise<SignedUrl> => gql(DownloadUrlQuery, { id, inline }).then((d) => d.downloadUrl);

export const signedInSource: FileSource = { key: "me", url: fetchDownloadUrl };
const SourceContext = createContext<FileSource>(signedInSource);
export const FileSourceProvider = SourceContext.Provider;
export const useFileSource = () => useContext(SourceContext);

/**
 * Saves a file: the link answers with "attachment", so the browser downloads it and the page stays.
 * `click` is injectable for tests.
 */
export async function downloadFile(id: string, click: (url: string) => void = clickLink, source: FileSource = signedInSource): Promise<void> {
  const { url } = await source.url(id, false);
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

export const previewUrlKey = (source: FileSource, id: string | undefined) => ["preview-url", source.key, id];

/** The preview link for a file. Refreshed before it expires; media players ask again if it lapses mid-play. */
export function usePreviewUrl(id: string | undefined) {
  const source = useFileSource();
  return useQuery({
    queryKey: previewUrlKey(source, id),
    queryFn: () => source.url(id!, true),
    enabled: !!id,
    staleTime: 10 * 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
}
