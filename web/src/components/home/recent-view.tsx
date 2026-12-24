"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DetailsPanel } from "@/components/files/details-panel";
import { FilePreview } from "@/components/files/file-preview";
import { ItemIcon } from "@/components/files/item-icon";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMore } from "@/components/ui/load-more";
import { PageHeader } from "@/components/ui/page-header";
import { formatBytes, formatModified } from "@/lib/format";
import { useMe } from "@/lib/hooks/drives";
import { useRecent, type RecentItem } from "@/lib/hooks/home";
import { refocusItem } from "@/lib/focus";

/** Where a file lives, as far as the user can see it: "My Files / Taxes", or "Shared with me / …". */
export function locationOf(item: Pick<RecentItem, "drive" | "path">): string {
  const root = item.drive.myRole === "NONE" ? "Shared with me" : item.drive.kind === "PERSONAL" ? "My Files" : item.drive.name;
  return [root, ...item.path.map((p) => p.name)].join(" / ");
}

/**
 * Home: files most recently uploaded or changed anywhere the user can reach (R36), with a "By me"
 * filter in the URL (?by=me, R37). Click for details, double-click to preview, as in Shared with me.
 */
export function RecentView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const byMe = params.get("by") === "me";
  const query = useRecent(byMe);
  const { data: me } = useMe();
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const firstPage = query.data?.pages[0]?.items.length ?? 0;
  const itemId = params.get("item") ?? undefined;
  const previewItem = items.find((i) => i.id === params.get("preview"));

  const setParams = (change: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const filter = (
    <div role="group" aria-label="Whose changes" className="flex rounded-full border border-rule-strong p-0.5">
      {[
        { label: "Everyone", on: !byMe, by: undefined },
        { label: "By me", on: byMe, by: "me" },
      ].map((o) => (
        <button
          key={o.label}
          type="button"
          aria-pressed={o.on}
          onClick={() => setParams({ by: o.by, item: undefined, preview: undefined })}
          className="h-8 rounded-full px-3.5 text-sm text-ink-muted hover:text-ink aria-pressed:bg-accent-soft aria-pressed:font-medium aria-pressed:text-accent-strong"
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  let body;
  if (query.isPending) {
    body = <p className="px-gutter text-ink-muted">Loading…</p>;
  } else if (query.isError) {
    body = (
      <EmptyState title="Couldn't load recent files">
        <p>
          {query.error.message}{" "}
          <button type="button" onClick={() => query.refetch()} className="text-accent underline underline-offset-2">
            Try again
          </button>
        </p>
      </EmptyState>
    );
  } else if (items.length === 0) {
    body = byMe ? (
      <EmptyState title="Nothing of yours yet">
        <p>Files you upload, rename, move or describe show up here, newest first.</p>
      </EmptyState>
    ) : (
      <EmptyState title="Nothing recent yet">
        <p>Files you and your family add or change show up here, newest first, so you can pick up where you left off.</p>
        <p>
          Start in <strong>My Files</strong> or a shared drive.
        </p>
      </EmptyState>
    );
  } else {
    body = (
      <>
        <ul aria-label={byMe ? "Your recent files" : "Recent files"} className="px-gutter">
          {items.map((item, i) => {
            const editor = item.lastEditor.id === me?.id ? "you" : (item.lastEditor.name ?? item.lastEditor.email);
            return (
              <li
                key={item.id}
                className={`border-b border-rule ${i < firstPage ? "animate-reveal" : ""}`}
                style={{ "--i": Math.min(i, 12) } as React.CSSProperties}
              >
                <button
                  type="button"
                  data-item-id={item.id}
                  onClick={() => setParams({ item: item.id, preview: undefined })}
                  onDoubleClick={() => setParams({ preview: item.id })}
                  aria-current={item.id === itemId ? "true" : undefined}
                  className="group flex w-full items-center gap-3 py-3 text-left hover:bg-paper-raised aria-[current=true]:bg-accent-soft"
                >
                  <ItemIcon kind={item.kind} category={item.category} size={20} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate group-hover:underline group-hover:underline-offset-2">{item.name}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {locationOf(item)} · {formatModified(item.modifiedAt)}
                      {editor ? ` by ${editor}` : ""}
                    </span>
                  </span>
                  <span className="tabular hidden shrink-0 text-sm text-ink-muted sm:block">{formatBytes(item.size)}</span>
                </button>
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
        <PageHeader eyebrow="Home" title="Recent" actions={filter} />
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
          files={items}
          onNavigate={(id) => setParams({ preview: id })}
          onClose={() => setParams({ preview: undefined })}
          onDetails={(id) => setParams({ item: id, preview: undefined })}
        />
      )}
    </div>
  );
}
