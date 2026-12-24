import type { FileSource, SignedUrl } from "@/lib/hooks/download";
import type { ZipManifestPage } from "@/lib/zip/manifest";
import { apiUrl } from "../config";

/** An item seen through a public link: no people, no drive, nothing above the linked item. */
export interface PublicItem {
  id: string;
  kind: "FILE" | "FOLDER";
  name: string;
  size: number | null;
  ext: string | null;
  category: string | null;
  mimeType: string | null;
  modifiedAt: string;
}

export interface PublicMeta {
  item: PublicItem;
  expiresAt: string;
}

export interface PublicFolderPage {
  folder: PublicItem;
  /** From the linked folder down to this folder's parent. */
  path: { id: string; name: string }[];
  items: PublicItem[];
  nextCursor: string | null;
}

/** The link is expired, revoked, or never existed (R34). */
export class LinkUnavailableError extends Error {
  constructor() {
    super("This link isn't available.");
  }
}
/** Something inside the link that isn't there (any more). */
export class NotInLinkError extends Error {
  constructor() {
    super("That isn't in this link any more.");
  }
}
export class RateLimitedError extends Error {
  constructor(readonly retryAfter: number) {
    super("Too many requests from this network. Try again in a few minutes.");
  }
}

/** The public-link routes on the API, called without credentials. */
export function publicApi(token: string, fetcher: typeof fetch = (i, init) => globalThis.fetch(i, init)) {
  const base = `${apiUrl()}/public/${encodeURIComponent(token)}`;
  async function get<T>(path: string): Promise<T> {
    const res = await fetcher(`${base}${path}`, { credentials: "omit", cache: "no-store" });
    if (res.ok) return (await res.json()) as T;
    const body = (await res.json().catch(() => ({}))) as { error?: string; retryAfter?: number };
    if (res.status === 429) throw new RateLimitedError(body.retryAfter ?? 60);
    if (body.error === "unavailable") throw new LinkUnavailableError();
    if (body.error === "not_found") throw new NotInLinkError();
    throw new Error(`The server answered ${res.status}.`);
  }
  const qs = (params: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  return {
    meta: () => get<PublicMeta>(""),
    list: (folderId?: string, after?: string) => get<PublicFolderPage>(`/list${qs({ folderId, after })}`),
    url: (id: string, inline: boolean) => get<SignedUrl>(`/url/${encodeURIComponent(id)}${inline ? "?inline=1" : ""}`),
    zipManifest: (folderId?: string, after?: string) => get<ZipManifestPage>(`/zipManifest${qs({ folderId, after })}`),
  };
}

/** Preview and download through a public link. */
export const publicSource = (token: string): FileSource => {
  const api = publicApi(token);
  return { key: `link:${token}`, url: api.url };
};
