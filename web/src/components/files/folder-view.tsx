"use client";

import { FolderPlus, Share2, Users } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MembersPanel } from "@/components/drives/members-panel";
import { useMoveItems, useRenameItem } from "@/lib/hooks/items";
import { useRestoreItems, useTrashItems } from "@/lib/hooks/trash";
import { useToasts } from "@/components/toast/toast-provider";
import { driveHref } from "@/components/shell/nav";
import { DropOverlay, type Dropped } from "@/components/upload/drop-overlay";
import { UploadButton, type UploadOptions } from "@/components/upload/upload-button";
import { useUploads } from "@/components/upload/upload-provider";
import type { PathedFile } from "@/lib/upload/manager";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMore } from "@/components/ui/load-more";
import { PageHeader } from "@/components/ui/page-header";
import { ApiError } from "@/lib/api/graphql";
import { useCreateFolder, useCreateFolderPaths, useFolder } from "@/lib/hooks/folder";
import { useViewMode } from "@/lib/hooks/view-mode";
import { Breadcrumbs, type Crumb } from "./breadcrumbs";
import { DetailsPanel } from "./details-panel";
import { canShareRole } from "./share-section";
import { FilePreview } from "./file-preview";
import { MoveDialog, type MoveSubject } from "./move-dialog";
import { RenameField } from "./rename-field";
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
  const createPaths = useCreateFolderPaths(driveId, folderId);
  const listRef = useRef<HTMLDivElement>(null);
  const uploads = useUploads();
  const renameItem = useRenameItem();
  const moveItems = useMoveItems();
  const [renamingId, setRenamingId] = useState<string>();
  const [moving, setMoving] = useState<MoveSubject[]>();
  // Successes go to toasts; errors stay here, on the page, until the next action.
  const [error, setError] = useState<string>();
  const toasts = useToasts();
  const trashItems = useTrashItems(driveId);
  const restoreItems = useRestoreItems(driveId);

  const replaceParams = (next: URLSearchParams) => {
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const setSort = (next: Sort) => replaceParams(withSort(params, next));
  const panelOpen = params.get("panel") === "members";
  const membersButton = useRef<HTMLButtonElement>(null);
  // One side panel at a time: members, or an item's details (?item=).
  const setPanel = (open: boolean) => {
    const next = new URLSearchParams(params);
    next.delete("item");
    if (open) next.set("panel", "members");
    else next.delete("panel");
    replaceParams(next);
    if (!open) requestAnimationFrame(() => membersButton.current?.focus());
  };
  const showDetails = (id: string | undefined, opts: { share?: boolean } = {}) => {
    const next = new URLSearchParams(params);
    next.delete("panel");
    next.delete("preview");
    next.delete("share");
    if (id) next.set("item", id);
    else next.delete("item");
    if (id && opts.share) next.set("share", "1");
    replaceParams(next);
  };
  const showPreview = (id: string | undefined) => {
    const next = new URLSearchParams(params);
    if (id) next.set("preview", id);
    else next.delete("preview");
    replaceParams(next);
  };

  const pages = query.data?.pages;
  const first = pages?.[0];
  const items: ListItem[] = pages?.flatMap((p) => p.items) ?? [];

  // ?item=<id> (from a search result): load pages until it's there, then scroll to it and focus it.
  // ?preview=<id> loads pages the same way, so the preview can step through the folder.
  const highlightId = params.get("item") ?? undefined;
  const previewId = params.get("preview") ?? undefined;
  const previewItem = previewId ? items.find((i) => i.id === previewId) : undefined;
  const found = !!highlightId && items.some((i) => i.id === highlightId);
  const wantMore = (!!highlightId && !found) || (!!previewId && !previewItem);
  const [revealed, setRevealed] = useState<string>();
  const select = (id: string) => {
    setRevealed(id); // already in view: no scrolling, and the panel takes focus
    showDetails(id);
  };
  const closeDetails = () => {
    const id = highlightId;
    showDetails(undefined);
    if (id) setFocusId(id);
  };
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  useEffect(() => {
    if (!wantMore || !hasNextPage || isFetchingNextPage) return;
    void fetchNextPage();
  }, [wantMore, hasNextPage, isFetchingNextPage, fetchNextPage]);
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
  // Someone with only a share starts from Shared with me, not the drive (which they can't open).
  const viaShare = drive.myRole === "NONE";
  const driveTitle = drive.kind === "PERSONAL" ? "My Files" : drive.name;
  const title = folder ? folder.name : driveTitle;
  const editable = canEdit(myRole);
  const crumbs: Crumb[] = folder
    ? [
        viaShare ? { label: "Shared with me", href: "/shared" } : { label: driveTitle, href: driveHref(driveId), folderId: null },
        ...folder.path.map((p) => ({ label: p.name, href: folderHref(driveId, p.id), folderId: p.id })),
        { label: folder.name, href: folderHref(driveId, folder.id) },
      ]
    : [];
  const parentHref = folder
    ? folder.path.length
      ? folderHref(driveId, folder.path[folder.path.length - 1]!.id)
      : viaShare
        ? "/shared"
        : driveHref(driveId)
    : undefined;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey && e.key === "ArrowUp" && parentHref) {
      e.preventDefault();
      router.push(parentHref);
    }
  };

  const empty = items.length === 0 && !creating;

  const moveInto = async (draggedId: string, target: { id: string | null; name: string }) => {
    const dragged = items.find((i) => i.id === draggedId);
    setError(undefined);
    try {
      await moveItems.mutateAsync({ ids: [draggedId], driveId, parentId: target.id });
      toasts.show({ text: `Moved ${dragged ? `“${dragged.name}”` : "it"} into ${target.name}.` });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't move it.");
    }
  };
  // Moves an item to the trash, with Undo (R24). Trashing the folder on screen goes up a level.
  const trash = async (item: { id: string; name: string }) => {
    setError(undefined);
    try {
      await trashItems.mutateAsync([item.id]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't move it to the trash.");
      return;
    }
    if (highlightId === item.id) showDetails(undefined);
    // Keep keyboard focus in the list: on the next item, or the one before when it was last.
    const at = items.findIndex((i) => i.id === item.id);
    const neighbor = at === -1 ? undefined : (items[at + 1] ?? items[at - 1]);
    if (neighbor) setFocusId(neighbor.id);
    if (folder?.id === item.id) router.push(parentHref ?? driveHref(driveId));
    const toast = toasts.show({
      text: `Moved “${item.name}” to the trash.`,
      action: {
        label: "Undo",
        run: () => {
          setError(undefined);
          restoreItems.mutateAsync([item.id]).then(
            () => toasts.update(toast, { text: `Restored “${item.name}”.` }),
            (err) => {
              toasts.dismiss(toast);
              setError(err instanceof Error ? err.message : "Couldn't restore it.");
            },
          );
        },
      },
    });
  };
  const startPlace = [
    ...(folder?.path.map((p) => ({ id: p.id, name: p.name })) ?? []),
    ...(folder ? [{ id: folder.id, name: folder.name }] : []),
  ];

  const shared = drive.kind === "SHARED";
  const destination = { driveId, parentId: folder?.id ?? null, folderName: title };
  const upload = (files: (File | PathedFile)[], opts: UploadOptions = {}) => uploads.add(files, destination, opts);
  const onDrop = ({ files, emptyFolders = [], unreadable }: Dropped) => {
    for (const path of unreadable) uploads.reject(path, "Couldn't be read from your computer.", destination);
    if (files.length) upload(files);
    if (emptyFolders.length) {
      createPaths.mutateAsync(emptyFolders).catch((err) =>
        setError(err instanceof Error ? `Couldn't create the empty folders: ${err.message}` : "Couldn't create the empty folders."),
      );
    }
  };

  return (
    <div className="flex min-h-full">
      <div onKeyDown={onKeyDown} ref={listRef} className="min-w-0 flex-1">
        <title>{`${title} · Clang Drive`}</title>
        {folder && (
          <Breadcrumbs crumbs={crumbs} onDropItem={editable ? (c, id) => void moveInto(id, { id: c.folderId ?? null, name: c.label }) : undefined} />
        )}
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
              {folder && canShareRole(myRole) && (
                <button
                  type="button"
                  onClick={() => showDetails(folder.id, { share: true })}
                  className="inline-flex h-10 items-center gap-2 rounded-md border border-rule-strong px-3.5 text-sm font-medium text-ink hover:bg-paper-sunken"
                >
                  <Share2 size={17} aria-hidden /> Share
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
                <UploadButton onFiles={upload} folderUnread={!!folder?.contentsPrivate} />
              )}
            </>
          }
        />
        {!empty && <Toolbar sort={sort} onSort={setSort} layout={layout} onLayout={setLayout} />}
        {error && (
          <p role="alert" className="px-gutter pb-3 text-sm text-signal">
            {error}
          </p>
        )}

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
            onSelect={(item) => select(item.id)}
            onOpen={(item) => showPreview(item.id)}
            onDetails={(item) => select(item.id)}
            onRename={editable ? (item) => setRenamingId(item.id) : undefined}
            onTrash={editable ? (item) => void trash(item) : undefined}
            renamingId={renamingId}
            renameField={(item) => (
              <RenameField
                name={item.name}
                kind={item.kind}
                className="flex-1"
                onRename={(name) => renameItem.mutateAsync({ id: item.id, name })}
                onDone={() => {
                  setRenamingId(undefined);
                  setFocusId(item.id);
                }}
              />
            )}
            onDropInto={editable ? (target, id) => void moveInto(id, { id: target.id, name: target.name }) : undefined}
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
      {highlightId && !panelOpen && (
        <DetailsPanel
          key={highlightId}
          itemId={highlightId}
          onClose={closeDetails}
          onMove={(item) => setMoving([{ id: item.id, name: item.name, kind: item.kind, parentId: item.parentId ?? null }])}
          onPreview={(item) => showPreview(item.id)}
          onTrash={(item) => void trash(item)}
          startSharing={params.get("share") === "1"}
        />
      )}
      {previewItem && (
        <FilePreview
          key="preview"
          item={previewItem}
          files={items.filter((i) => i.kind === "FILE")}
          onNavigate={showPreview}
          onClose={() => {
            showPreview(undefined);
            setFocusId(previewItem.id);
          }}
          onDetails={(id) => showDetails(id)}
        />
      )}
      {moving && (
        <MoveDialog
          items={moving}
          driveId={driveId}
          driveName={driveTitle}
          start={startPlace}
          onClose={() => setMoving(undefined)}
          onMoved={(dest) => toasts.show({ text: `Moved ${moving.length === 1 ? `“${moving[0]!.name}”` : `${moving.length} items`} into ${dest.name}.` })}
        />
      )}
    </div>
  );
}
