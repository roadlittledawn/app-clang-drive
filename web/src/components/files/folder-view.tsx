"use client";

import { FolderPlus, Users } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MembersPanel } from "@/components/drives/members-panel";
import { driveHref } from "@/components/shell/nav";
import { DropOverlay, type Dropped } from "@/components/upload/drop-overlay";
import { UploadButton } from "@/components/upload/upload-button";
import { useUploads } from "@/components/upload/upload-provider";
import type { PathedFile } from "@/lib/upload/manager";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMore } from "@/components/ui/load-more";
import { PageHeader } from "@/components/ui/page-header";
import { ApiError } from "@/lib/api/graphql";
import { useCreateFolder, useFolder } from "@/lib/hooks/folder";
import { useViewMode } from "@/lib/hooks/view-mode";
import { Breadcrumbs, type Crumb } from "./breadcrumbs";
import { ItemList, type ListItem } from "./item-list";
import { NewFolderRow } from "./new-folder-row";
import { parseSort, toggleSort, withSort, type Sort } from "./sort";
import { Toolbar } from "./toolbar";

export const folderHref = (driveId: string, folderId: string) => `${driveHref(driveId)}/folder/${folderId}`;

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Only you can see this",
  MANAGER: "Shared drive · You manage it",
  EDITOR: "Shared drive · You can edit",
  VIEWER: "Shared drive · You can view",
};

const canEdit = (role: string) => role === "OWNER" || role === "MANAGER" || role === "EDITOR";

/** A drive's root (folderId undefined) or one of its folders (R13, R14, R12). */
export function FolderView({ driveId, folderId }: { driveId: string; folderId?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const sort = parseSort(params);
  const [layout, setLayout] = useViewMode();
  const [creating, setCreating] = useState(false);
  const [focusId, setFocusId] = useState<string>();
  const query = useFolder(driveId, folderId, sort);
  const create = useCreateFolder(driveId, folderId);
  const listRef = useRef<HTMLDivElement>(null);
  const uploads = useUploads();

  const replaceParams = (next: URLSearchParams) => {
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const setSort = (next: Sort) => replaceParams(withSort(params, next));
  const panelOpen = params.get("panel") === "members";
  const membersButton = useRef<HTMLButtonElement>(null);
  const setPanel = (open: boolean) => {
    const next = new URLSearchParams(params);
    if (open) next.set("panel", "members");
    else next.delete("panel");
    replaceParams(next);
    if (!open) requestAnimationFrame(() => membersButton.current?.focus());
  };

  const pages = query.data?.pages;
  const first = pages?.[0];
  const items: ListItem[] = pages?.flatMap((p) => p.items) ?? [];

  // ?item=<id> (from a search result): load pages until it's there, then scroll to it and focus it.
  const highlightId = params.get("item") ?? undefined;
  const found = !!highlightId && items.some((i) => i.id === highlightId);
  const [revealed, setRevealed] = useState<string>();
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  useEffect(() => {
    if (!highlightId || found || !hasNextPage || isFetchingNextPage) return;
    void fetchNextPage();
  }, [highlightId, found, hasNextPage, isFetchingNextPage, fetchNextPage]);
  useEffect(() => {
    if (!found || revealed === highlightId) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-item-id="${highlightId}"]`);
    if (!el) return;
    el.scrollIntoView?.({ block: "center" });
    el.focus({ preventScroll: true });
    setRevealed(highlightId);
  }, [found, highlightId, revealed]);

  // After creating a folder, focus it once it appears in the refreshed listing.
  useEffect(() => {
    if (!focusId) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-item-id="${focusId}"]`);
    if (el) {
      el.focus();
      setFocusId(undefined);
    }
  }, [focusId, pages]);

  if (query.isPending) {
    return (
      <div aria-busy="true">
        <PageHeader title={<span className="text-ink-muted">Loading…</span>} />
        <ul className="px-gutter" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="flex h-12 items-center gap-3 border-b border-rule">
              <span className="size-4 rounded-sm bg-paper-sunken" />
              <span className="h-3 rounded-sm bg-paper-sunken" style={{ width: `${30 + ((i * 17) % 40)}%` }} />
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (query.isError || !first) {
    const notFound = query.error instanceof ApiError && query.error.code === "NOT_FOUND";
    return (
      <>
        <PageHeader title={notFound ? "Folder not found" : "Couldn't load this folder"} />
        <EmptyState title={notFound ? "It may have been moved, deleted, or you no longer have access" : "Something went wrong"}>
          {notFound ? (
            <p>Pick a drive from the list to keep browsing.</p>
          ) : (
            <p>
              {query.error?.message}{" "}
              <button type="button" onClick={() => query.refetch()} className="text-accent underline underline-offset-2">
                Try again
              </button>
            </p>
          )}
        </EmptyState>
      </>
    );
  }

  const { drive, folder, myRole } = first;
  const driveTitle = drive.kind === "PERSONAL" ? "My Files" : drive.name;
  const title = folder ? folder.name : driveTitle;
  const editable = canEdit(myRole);
  const crumbs: Crumb[] = folder
    ? [
        { label: driveTitle, href: driveHref(driveId) },
        ...folder.path.map((p) => ({ label: p.name, href: folderHref(driveId, p.id) })),
        { label: folder.name, href: folderHref(driveId, folder.id) },
      ]
    : [];
  const parentHref = folder
    ? folder.path.length
      ? folderHref(driveId, folder.path[folder.path.length - 1]!.id)
      : driveHref(driveId)
    : undefined;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey && e.key === "ArrowUp" && parentHref) {
      e.preventDefault();
      router.push(parentHref);
    }
  };

  const empty = items.length === 0 && !creating;

  const shared = drive.kind === "SHARED";
  const destination = { driveId, parentId: folder?.id ?? null, folderName: title };
  const upload = (files: (File | PathedFile)[]) => uploads.add(files, destination);
  const onDrop = ({ files, unreadable }: Dropped) => {
    for (const path of unreadable) uploads.reject(path, "Couldn't be read from your computer.", destination);
    if (files.length) upload(files);
  };

  return (
    <div className="flex min-h-full">
      <div onKeyDown={onKeyDown} ref={listRef} className="min-w-0 flex-1">
        <title>{`${title} · Clang Drive`}</title>
        {folder && <Breadcrumbs crumbs={crumbs} />}
        <PageHeader
          eyebrow={folder ? undefined : ROLE_LABEL[myRole]}
          title={title}
          actions={
            <>
              {shared && (
                <button
                  ref={membersButton}
                  type="button"
                  onClick={() => setPanel(!panelOpen)}
                  aria-expanded={panelOpen}
                  className="inline-flex h-10 items-center gap-2 rounded-md border border-rule-strong px-3.5 text-sm font-medium text-ink hover:bg-paper-sunken aria-expanded:bg-accent-soft aria-expanded:text-accent-strong"
                >
                  <Users size={17} aria-hidden /> Members
                </button>
              )}
              {editable && (
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  disabled={creating}
                  className="inline-flex h-10 items-center gap-2 rounded-md border border-rule-strong px-3.5 text-sm font-medium text-ink hover:bg-paper-sunken disabled:opacity-60"
                >
                  <FolderPlus size={17} aria-hidden /> New folder
                </button>
              )}
              {editable && (
                <UploadButton onFiles={upload} />
              )}
            </>
          }
        />
        {!empty && <Toolbar sort={sort} onSort={setSort} layout={layout} onLayout={setLayout} />}

        {empty ? (
          <EmptyState title={folder ? "This folder is empty" : drive.kind === "PERSONAL" ? "Your files live here" : `Nothing in ${drive.name} yet`}>
            {!folder && (
              <p>
                {drive.kind === "PERSONAL"
                  ? "Only you can see what's in My Files, unless you share something from it."
                  : "Everyone in this drive can see what's in it."}
              </p>
            )}
            {editable ? (
              <p>
                Drag files or whole folders onto this page, or use <strong>Upload</strong>. Folders keep their structure.
                Or make a <strong>New folder</strong> to start organizing.
              </p>
            ) : (
              <p>You can view this drive. Ask a manager if you need to add things.</p>
            )}
          </EmptyState>
        ) : (
          <ItemList
            items={items}
            layout={layout}
            sort={sort}
            onSort={(field) => setSort(toggleSort(sort, field))}
            hrefFor={(item) => (item.kind === "FOLDER" ? folderHref(driveId, item.id) : undefined)}
            revealCount={first.items.length}
            highlightId={highlightId}
            leading={
              creating && (
                <NewFolderRow
                  onCreate={(name) => create.mutateAsync(name)}
                  onDone={(id) => {
                    setCreating(false);
                    if (id) setFocusId(id);
                  }}
                />
              )
            }
          />
        )}

        {query.hasNextPage && <LoadMore onMore={() => query.fetchNextPage()} loading={query.isFetchingNextPage} />}
      </div>
      {editable && <DropOverlay folderName={title} onDrop={onDrop} />}
      {shared && panelOpen && <MembersPanel driveId={driveId} onClose={() => setPanel(false)} />}
    </div>
  );
}
