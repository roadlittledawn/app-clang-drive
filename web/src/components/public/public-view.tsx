"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronRight, Download, Eye, FolderDown } from "lucide-react";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { FilePreview } from "@/components/files/file-preview";
import { ItemIcon } from "@/components/files/item-icon";
import { LoadMore } from "@/components/ui/load-more";
import { ZipProgress } from "@/components/zip/zip-progress";
import { LinkUnavailableError, NotInLinkError, publicApi, publicSource, RateLimitedError, type PublicItem } from "@/lib/api/public";
import { formatBytes, formatModified } from "@/lib/format";
import { downloadFile, FileSourceProvider, useFileSource } from "@/lib/hooks/download";
import { typeLabel } from "@/lib/items/labels";
import { previewKind } from "@/lib/items/preview";
import { zipPublicFolder } from "@/lib/zip/start";
import { Wordmark } from "@/components/brand/wordmark";

const noRetry = (count: number, err: unknown) =>
  !(err instanceof LinkUnavailableError || err instanceof NotInLinkError || err instanceof RateLimitedError) && count < 2;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");
const expiryText = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

/**
 * A file or folder seen through a public link, without signing in (R34): browse, preview and
 * download, nothing above the linked item, nothing to change. An expired or revoked link says so.
 */
export function PublicView() {
  const { token } = useParams<{ token: string }>();
  const api = useMemo(() => publicApi(token), [token]);
  const source = useMemo(() => publicSource(token), [token]);
  const meta = useQuery({ queryKey: ["public", token, "meta"], queryFn: api.meta, retry: noRetry, refetchOnWindowFocus: false });

  let body;
  if (meta.isPending) body = <p className="text-ink-muted">Loading…</p>;
  else if (meta.isError) body = meta.error instanceof LinkUnavailableError ? <Unavailable /> : <Problem error={meta.error} onRetry={() => meta.refetch()} />;
  else
    body = (
      <>
        <p className="label-caps mb-2">Shared with a public link · Until {expiryText(meta.data.expiresAt)}</p>
        {meta.data.item.kind === "FOLDER" ? <PublicFolder token={token} root={meta.data.item} api={api} /> : <PublicFile item={meta.data.item} />}
      </>
    );

  return (
    <FileSourceProvider value={source}>
      <div className="min-h-screen">
        <header className="flex items-center justify-between border-b border-rule px-gutter py-4">
          <Wordmark className="text-[1.75rem]" />
        </header>
        <main className="mx-auto max-w-4xl px-gutter py-8">{body}</main>
      </div>
    </FileSourceProvider>
  );
}

function Unavailable() {
  return (
    <section className="max-w-xl border-t border-rule pt-6">
      <h1 className="font-display text-3xl italic">This link isn&apos;t available</h1>
      <p className="mt-3 text-ink-muted">
        It may have expired, or the person who shared it may have turned it off. Ask them for a new link.
      </p>
    </section>
  );
}

function Problem({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <section className="max-w-xl border-t border-rule pt-6" role="alert">
      <h1 className="font-display text-2xl italic">Couldn&apos;t open this link</h1>
      <p className="mt-3 text-ink-muted">
        {messageOf(error)}{" "}
        {!(error instanceof RateLimitedError) && (
          <button type="button" onClick={onRetry} className="text-accent underline underline-offset-2">
            Try again
          </button>
        )}
      </p>
    </section>
  );
}

function useDownload() {
  const [error, setError] = useState<string>();
  const source = useFileSource();
  return {
    error,
    run: async (id: string) => {
      setError(undefined);
      try {
        await downloadFile(id, undefined, source);
      } catch (err) {
        setError(messageOf(err));
      }
    },
  };
}

/** A single linked file: what it is, a preview when the browser can show it, and Download. */
function PublicFile({ item }: { item: PublicItem }) {
  const [previewing, setPreviewing] = useState(false);
  const download = useDownload();
  const canPreview = !!previewKind(item);
  return (
    <section>
      <div className="flex items-start gap-4 border-y border-rule py-6">
        <ItemIcon kind="FILE" category={item.category} size={36} />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl leading-tight break-words">{item.name}</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {typeLabel(item)} · {formatBytes(item.size)} · Modified {formatModified(item.modifiedAt)}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {canPreview && (
              <button
                type="button"
                onClick={() => setPreviewing(true)}
                className="inline-flex h-10 items-center gap-2 rounded-md border border-rule-strong px-3.5 text-sm font-medium hover:bg-paper-sunken"
              >
                <Eye size={17} aria-hidden /> Preview
              </button>
            )}
            <button
              type="button"
              onClick={() => void download.run(item.id)}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-strong"
            >
              <Download size={17} aria-hidden /> Download
            </button>
          </div>
          {download.error && (
            <p role="alert" className="mt-2 text-sm text-signal">
              {download.error}
            </p>
          )}
        </div>
      </div>
      {previewing && <FilePreview item={item} files={[item]} onNavigate={() => {}} onClose={() => setPreviewing(false)} />}
    </section>
  );
}

/** A linked folder: its contents, folders inside it (?folder=), and previews of its files (?preview=). */
function PublicFolder({ token, root, api }: { token: string; root: PublicItem; api: ReturnType<typeof publicApi> }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const folderId = params.get("folder") ?? root.id;
  const previewId = params.get("preview") ?? undefined;
  const download = useDownload();
  const query = useInfiniteQuery({
    queryKey: ["public", token, "list", folderId],
    queryFn: ({ pageParam }) => api.list(folderId === root.id ? undefined : folderId, pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry: noRetry,
    refetchOnWindowFocus: false,
  });

  const go = (change: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const openFolder = (id: string) => go({ folder: id === root.id ? undefined : id, preview: undefined });

  const first = query.data?.pages[0];
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const files = items.filter((i) => i.kind === "FILE");
  const previewItem = files.find((f) => f.id === previewId);
  const folder = first?.folder ?? root;
  const crumbs = first ? [...first.path] : [];

  return (
    <section>
      <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-1 text-sm text-ink-muted">
        {crumbs.map((c) => (
          <span key={c.id} className="flex items-center gap-1">
            <button type="button" onClick={() => openFolder(c.id)} className="underline-offset-4 hover:text-ink hover:underline">
              {c.name}
            </button>
            <ChevronRight size={14} aria-hidden />
          </span>
        ))}
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-3xl leading-tight break-words">{folder.name}</h1>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => void zipPublicFolder(api, folder, root.id)}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-rule-strong px-3.5 text-sm font-medium hover:bg-paper-sunken"
          >
            <FolderDown size={17} aria-hidden /> Download as zip
          </button>
        )}
      </div>
      {/* Zips in progress float at the bottom right (full width on phones). */}
      <div className="fixed inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-30 md:inset-x-auto md:right-5 md:bottom-5 md:w-[26rem]">
        <ZipProgress />
      </div>

      {query.isPending ? (
        <p className="mt-6 text-ink-muted">Loading…</p>
      ) : query.isError ? (
        query.error instanceof LinkUnavailableError ? (
          <Unavailable />
        ) : (
          <div className="mt-6">
            <Problem error={query.error} onRetry={() => (query.error instanceof NotInLinkError ? openFolder(root.id) : query.refetch())} />
          </div>
        )
      ) : items.length === 0 ? (
        <p className="mt-6 text-ink-muted">This folder is empty.</p>
      ) : (
        <>
          <ul aria-label={`In ${folder.name}`} className="mt-5 border-t border-rule">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-2 border-b border-rule">
                <button
                  type="button"
                  onClick={() => (item.kind === "FOLDER" ? openFolder(item.id) : go({ preview: item.id }))}
                  className="group flex min-w-0 flex-1 items-center gap-3 py-3 text-left hover:bg-paper-raised"
                >
                  <ItemIcon kind={item.kind} category={item.category} size={20} />
                  <span className={`min-w-0 flex-1 truncate group-hover:underline group-hover:underline-offset-2 ${item.kind === "FOLDER" ? "font-medium" : ""}`}>
                    {item.name}
                  </span>
                  <span className="tabular hidden shrink-0 text-sm text-ink-muted sm:block">
                    {item.kind === "FOLDER" ? "Folder" : formatBytes(item.size)}
                  </span>
                </button>
                {item.kind === "FILE" && (
                  <button
                    type="button"
                    onClick={() => void download.run(item.id)}
                    aria-label={`Download ${item.name}`}
                    title="Download"
                    className="grid size-10 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-paper-sunken hover:text-ink"
                  >
                    <Download size={17} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {download.error && (
            <p role="alert" className="mt-2 text-sm text-signal">
              {download.error}
            </p>
          )}
          {query.hasNextPage && <LoadMore onMore={() => query.fetchNextPage()} loading={query.isFetchingNextPage} />}
        </>
      )}

      {previewItem && (
        <FilePreview item={previewItem} files={files} onNavigate={(id) => go({ preview: id })} onClose={() => go({ preview: undefined })} />
      )}
    </section>
  );
}
