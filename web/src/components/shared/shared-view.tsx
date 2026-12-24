"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DetailsPanel } from "@/components/files/details-panel";
import { FilePreview } from "@/components/files/file-preview";
import { folderHref } from "@/components/files/folder-view";
import { ItemIcon } from "@/components/files/item-icon";
import { SHARE_ROLE_NAME } from "@/components/files/share-section";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMore } from "@/components/ui/load-more";
import { PageHeader } from "@/components/ui/page-header";
import { formatBytes, formatModified } from "@/lib/format";
import { useSharedWithMe } from "@/lib/hooks/shares";
import { refocusItem } from "@/lib/focus";

/** Files and folders others shared with you, newest first, with who shared them and when (R31). */
export function SharedView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const query = useSharedWithMe();
  const entries = query.data?.pages.flatMap((p) => p.entries) ?? [];
  const firstPage = query.data?.pages[0]?.entries.length ?? 0;
  const itemId = params.get("item") ?? undefined;
  const previewId = params.get("preview") ?? undefined;
  const files = entries.filter((e) => e.item.kind === "FILE").map((e) => e.item);
  const previewItem = files.find((f) => f.id === previewId);

  const setParams = (change: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  let body;
  if (query.isPending) {
    body = <p className="px-gutter text-ink-muted">Loading…</p>;
  } else if (query.isError) {
    body = (
      <EmptyState title="Couldn't load what's shared with you">
        <p>
          {query.error.message}{" "}
          <button type="button" onClick={() => query.refetch()} className="text-accent underline underline-offset-2">
            Try again
          </button>
        </p>
      </EmptyState>
    );
  } else if (entries.length === 0) {
    body = (
      <EmptyState title="Nothing shared with you yet">
        <p>
          When someone shares a file or folder with you, it appears here, with who shared it. A shared folder includes
          everything inside it, including what&apos;s added later.
        </p>
        <p>Shared drives you belong to are listed separately, under Shared drives.</p>
      </EmptyState>
    );
  } else {
    body = (
      <>
        <ul aria-label="Shared with you" className="px-gutter">
          {entries.map((e, i) => {
            const { item } = e;
            const by = e.sharedBy.name ?? e.sharedBy.email;
            const meta = `${by} shared ${formatModified(e.sharedAt)} · ${SHARE_ROLE_NAME[e.role]}`;
            const row = "group flex items-center gap-3 py-3 hover:bg-paper-raised";
            const inner = (
              <>
                <ItemIcon kind={item.kind} category={item.category} size={20} />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block truncate group-hover:underline group-hover:underline-offset-2 ${item.kind === "FOLDER" ? "font-medium" : ""}`}
                  >
                    {item.name}
                  </span>
                  <span className="block truncate text-xs text-ink-muted">{meta}</span>
                </span>
                <span className="tabular hidden shrink-0 text-sm text-ink-muted sm:block">
                  {item.kind === "FOLDER" ? "Folder" : formatBytes(item.size)}
                </span>
              </>
            );
            return (
              <li
                key={`${item.id}-${e.sharedAt}`}
                className={`border-b border-rule ${i < firstPage ? "animate-reveal" : ""}`}
                style={{ "--i": Math.min(i, 12) } as React.CSSProperties}
              >
                {item.kind === "FOLDER" ? (
                  <Link href={folderHref(item.driveId, item.id)} className={row}>
                    {inner}
                  </Link>
                ) : (
                  <button
                    type="button"
                    data-item-id={item.id}
                    onClick={() => setParams({ item: item.id, preview: undefined })}
                    onDoubleClick={() => setParams({ preview: item.id })}
                    aria-current={item.id === itemId ? "true" : undefined}
                    className={`${row} w-full text-left aria-[current=true]:bg-accent-soft`}
                  >
                    {inner}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {query.hasNextPage && <LoadMore onMore={() => query.fetchNextPage()} loading={query.isFetchingNextPage} />}
      </>
    );
  }

  return (
    <div className="flex min-h-full">
      <div className="min-w-0 flex-1">
        <title>Shared with me · Clang Drive</title>
        <PageHeader title="Shared with me" />
        {body}
      </div>
      {itemId && (
        <DetailsPanel
          key={itemId}
          itemId={itemId}
          onClose={() => {
            setParams({ item: undefined });
            refocusItem(itemId);
          }}
          onPreview={(item) => setParams({ preview: item.id })}
        />
      )}
      {previewItem && (
        <FilePreview
          item={previewItem}
          files={files}
          onNavigate={(id) => setParams({ preview: id })}
          onClose={() => setParams({ preview: undefined })}
          onDetails={(id) => setParams({ item: id, preview: undefined })}
        />
      )}
    </div>
  );
}
