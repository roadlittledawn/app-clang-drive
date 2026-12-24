"use client";

import { ArrowDown, ArrowUp, EyeOff, Info } from "lucide-react";
import Link from "next/link";
import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import type { FolderQuery, SortField } from "@/gql/graphql";
import { formatBytes, formatModified } from "@/lib/format";
import { ITEM_DRAG_TYPE } from "@/lib/items/labels";
import { ItemIcon } from "./item-icon";
import { SORT_LABELS, type Sort } from "./sort";
import { useRovingFocus } from "./use-roving-focus";

export type ListItem = FolderQuery["folder"]["items"][number];

/** "Don't read contents" is on (R56). */
const PrivateMark = ({ className = "shrink-0" }: { className?: string }) => (
  <span title="Contents not read for search or AI" className={`text-ink-muted ${className}`}>
    <EyeOff size={13} aria-hidden />
    <span className="sr-only">(contents not read)</span>
  </span>
);
export type Layout = "list" | "grid";

interface Props {
  items: ListItem[];
  layout: Layout;
  sort: Sort;
  onSort: (field: SortField) => void;
  /** Where a folder opens; files have no destination yet (preview comes later). */
  hrefFor: (item: ListItem) => string | undefined;
  /** Rendered first, e.g. the new-folder row. */
  leading?: ReactNode;
  /** Items in the first page animate in; later pages don't. */
  revealCount?: number;
  /** An item to pick out, e.g. the file a search result pointed to. */
  highlightId?: string;
  /** Clicking a file, or Enter on it (folders open). */
  onSelect?: (item: ListItem) => void;
  /** Double-click or Space on a file: preview it. */
  onOpen?: (item: ListItem) => void;
  /** The details button, or "i". */
  onDetails?: (item: ListItem) => void;
  /** F2 (editors): the parent sets renamingId and renders renameField. */
  onRename?: (item: ListItem) => void;
  /** Delete (or ⌘⌫) moves it to the trash (editors). */
  onTrash?: (item: ListItem) => void;
  renamingId?: string;
  renameField?: (item: ListItem) => ReactNode;
  /** Drag an item onto a folder to move it there (editors). */
  onDropInto?: (folder: ListItem, draggedId: string) => void;
}

const meta = (item: ListItem) =>
  item.kind === "FOLDER" ? `Folder · ${formatModified(item.modifiedAt)}` : `${formatBytes(item.size)} · ${formatModified(item.modifiedAt)}`;

function SortHeader({ field, sort, onSort, className = "" }: { field: SortField; sort: Sort; onSort: Props["onSort"]; className?: string }) {
  const active = sort.field === field;
  const Arrow = sort.direction === "ASC" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      aria-label={`Sort by ${SORT_LABELS[field]}${active ? `, ${sort.direction === "ASC" ? "ascending" : "descending"}` : ""}`}
      className={`inline-flex min-h-6 items-center gap-1 label-caps hover:text-ink ${active ? "text-ink" : ""} ${className}`}
    >
      {SORT_LABELS[field]}
      {active && <Arrow size={12} aria-hidden />}
    </button>
  );
}

/**
 * A folder's items as a dense list (default) or a grid. One Tab stop with arrow-key navigation;
 * Enter opens a folder (it's a link, so middle-click and "open in new tab" work too).
 */
export function ItemList({
  items,
  layout,
  sort,
  onSort,
  hrefFor,
  leading,
  revealCount = 0,
  highlightId,
  onSelect,
  onOpen,
  onDetails,
  onRename,
  onTrash,
  renamingId,
  renameField,
  onDropInto,
}: Props) {
  const { itemProps } = useRovingFocus(items.length, layout);
  const [dragged, setDragged] = useState<string>();
  const [dropTarget, setDropTarget] = useState<string>();

  const accepts = (e: DragEvent, item: ListItem) => item.kind === "FOLDER" && item.id !== dragged && e.dataTransfer.types.includes(ITEM_DRAG_TYPE);

  const body = (item: ListItem, index: number, className: string, children: ReactNode) => {
    const href = hrefFor(item);
    const roving = itemProps(index);
    const shortcuts = [onOpen && !href && "Space", onDetails && "i", onRename && "F2", onTrash && "Delete"].filter(Boolean).join(" ");
    const common = {
      ...roving,
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key === "F2" && onRename) {
          e.preventDefault();
          onRename(item);
        } else if (onTrash && (e.key === "Delete" || (e.key === "Backspace" && e.metaKey))) {
          e.preventDefault();
          onTrash(item);
        } else if (e.key === "i" && onDetails && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          onDetails(item);
        } else if (e.key === " " && !href && onOpen) {
          e.preventDefault();
          onOpen(item);
        } else if (e.key === "Enter" && !href && onSelect) {
          e.preventDefault();
          onSelect(item);
        } else roving.onKeyDown(e);
      },
      onClick: !href && onSelect ? () => onSelect(item) : undefined,
      onDoubleClick: !href && onOpen ? () => onOpen(item) : undefined,
      "data-item-id": item.id,
      "data-highlighted": item.id === highlightId ? "" : undefined,
      "data-drop-target": item.id === dropTarget ? "" : undefined,
      "aria-label": item.name,
      "aria-describedby": `meta-${item.id}`,
      "aria-keyshortcuts": shortcuts || undefined,
      "aria-current": !href && item.id === highlightId ? ("true" as const) : undefined,
      role: href ? undefined : onSelect ? "button" : undefined,
      className: `${className} ${!href && onSelect ? "cursor-pointer" : ""} data-drop-target:outline-2 data-drop-target:outline-accent data-drop-target:bg-accent-soft`,
      style: index < revealCount ? ({ "--i": Math.min(index, 12) } as React.CSSProperties) : undefined,
      ...(onDropInto && {
        draggable: true,
        onDragStart: (e: DragEvent) => {
          e.dataTransfer.setData(ITEM_DRAG_TYPE, item.id);
          e.dataTransfer.effectAllowed = "move";
          setDragged(item.id);
        },
        onDragEnd: () => {
          setDragged(undefined);
          setDropTarget(undefined);
        },
        onDragOver: (e: DragEvent) => {
          if (!accepts(e, item)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          if (dropTarget !== item.id) setDropTarget(item.id);
        },
        onDragLeave: (e: DragEvent) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget((t) => (t === item.id ? undefined : t));
        },
        onDrop: (e: DragEvent) => {
          const id = e.dataTransfer.getData(ITEM_DRAG_TYPE);
          setDropTarget(undefined);
          if (!id || !accepts(e, item)) return;
          e.preventDefault();
          onDropInto(item, id);
        },
      }),
    };
    return href ? (
      <Link href={href} {...common}>
        {children}
      </Link>
    ) : (
      <div {...common}>{children}</div>
    );
  };

  /**
   * Opens the details panel by mouse; the keyboard uses "i" on the row, so it stays out of the Tab
   * order. Shown while the row is hovered, focused or picked out, and always on touch screens, which
   * can't hover.
   */
  const detailsButton = (item: ListItem, className: string) =>
    onDetails && (
      <button
        type="button"
        tabIndex={-1}
        onClick={() => onDetails(item)}
        aria-label={`Details for ${item.name}`}
        title="Details (i)"
        className={`grid size-8 place-items-center rounded-sm text-ink-muted opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 group-has-data-highlighted/row:opacity-100 hover:bg-paper-sunken hover:text-ink focus-visible:opacity-100 pointer-coarse:opacity-100 ${className}`}
      >
        <Info size={16} aria-hidden />
      </button>
    );

  const reveal = (index: number) => (index < revealCount ? "animate-reveal" : "");

  if (layout === "grid") {
    return (
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3 px-gutter pb-8" aria-label="Items">
        {leading && <li className="col-span-full">{leading}</li>}
        {items.map((item, i) => (
          <li key={item.id} className="group/row relative">
            {item.id === renamingId && renameField ? (
              <div className="flex h-full flex-col gap-2 rounded-md border border-accent p-3">
                <span className="grid aspect-[4/3] place-items-center rounded-sm bg-paper-sunken">
                  <ItemIcon kind={item.kind} category={item.category} size={34} />
                </span>
                {renameField(item)}
              </div>
            ) : body(
              item,
              i,
              `group flex h-full flex-col gap-2 rounded-md border border-rule p-3 outline-offset-2 hover:border-rule-strong hover:bg-paper-raised focus-visible:bg-paper-raised data-highlighted:border-accent data-highlighted:bg-accent-soft ${reveal(i)}`,
              <>
                <GridPreview item={item} />
                <span className="line-clamp-2 text-sm font-medium break-words">
                  {item.name}
                  {item.skipContents && <PrivateMark className="ml-1.5 inline align-[-2px]" />}
                </span>
                <span id={`meta-${item.id}`} className="text-xs text-ink-muted tabular">
                  {meta(item)}
                </span>
              </>,
            )}
            {item.id !== renamingId && detailsButton(item, "absolute top-1.5 right-1.5 bg-paper/80")}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="@container pb-8">
      <div
        className={`hidden grid-cols-[1fr_9rem_6.5rem] items-center gap-4 border-b border-rule px-gutter pb-2 @2xl:grid ${onDetails ? "pr-[calc(var(--spacing-gutter)+2.5rem)]" : ""}`}
      >
        <SortHeader field="NAME" sort={sort} onSort={onSort} />
        <SortHeader field="MODIFIED" sort={sort} onSort={onSort} />
        <SortHeader field="SIZE" sort={sort} onSort={onSort} className="justify-self-end" />
      </div>
      <ul aria-label="Items">
        {leading && <li>{leading}</li>}
        {items.map((item, i) => (
          <li key={item.id} className="group/row relative border-b border-rule">
            {item.id === renamingId && renameField ? (
              <div className="flex min-h-12 items-center gap-3 bg-paper-raised px-gutter py-2">
                <ItemIcon kind={item.kind} category={item.category} />
                {renameField(item)}
              </div>
            ) : body(
              item,
              i,
              `grid min-h-12 grid-cols-[1fr] items-center gap-4 px-gutter py-2 ${onDetails ? "pr-[calc(var(--spacing-gutter)+2.5rem)]" : ""} outline-offset-[-2px] hover:bg-paper-raised focus-visible:bg-accent-soft data-highlighted:bg-accent-soft data-highlighted:shadow-[inset_3px_0_0_var(--color-accent)] @2xl:grid-cols-[1fr_9rem_6.5rem] ${reveal(i)}`,
              <>
                <span className="flex min-w-0 items-center gap-3">
                  <ItemIcon kind={item.kind} category={item.category} />
                  <span className="min-w-0">
                    <span className={`flex items-center gap-1.5 ${item.kind === "FOLDER" ? "font-medium" : ""}`}>
                      <span className="truncate">{item.name}</span>
                      {item.skipContents && <PrivateMark />}
                    </span>
                    <span id={`meta-${item.id}`} className="block text-xs text-ink-muted tabular @2xl:sr-only">
                      {meta(item)}
                    </span>
                  </span>
                </span>
                <span aria-hidden className="hidden text-sm text-ink-muted tabular @2xl:block">
                  {formatModified(item.modifiedAt)}
                </span>
                <span aria-hidden className="hidden justify-self-end text-sm text-ink-muted tabular @2xl:block">
                  {item.kind === "FOLDER" ? "—" : formatBytes(item.size)}
                </span>
              </>,
            )}
            {item.id !== renamingId && detailsButton(item, "absolute top-1/2 right-[calc(var(--spacing-gutter)-0.25rem)] -translate-y-1/2")}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A grid card's picture: the image's thumbnail, cropped to fill the card, or the type icon when
 * there's none yet (still processing, not an image) or it fails to load.
 */
function GridPreview({ item }: { item: ListItem }) {
  const [failed, setFailed] = useState<string>();
  const src = item.thumbnailUrl && item.thumbnailUrl !== failed ? item.thumbnailUrl : undefined;
  return (
    <span className="grid aspect-[4/3] place-items-center overflow-hidden rounded-sm bg-paper-sunken">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link: nothing to optimize
        <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} className="size-full object-cover" />
      ) : (
        <ItemIcon kind={item.kind} category={item.category} size={34} />
      )}
    </span>
  );
}
