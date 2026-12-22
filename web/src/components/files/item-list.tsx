"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { FolderQuery, SortField } from "@/gql/graphql";
import { formatBytes, formatModified } from "@/lib/format";
import { ItemIcon } from "./item-icon";
import { SORT_LABELS, type Sort } from "./sort";
import { useRovingFocus } from "./use-roving-focus";

export type ListItem = FolderQuery["folder"]["items"][number];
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
      className={`inline-flex items-center gap-1 label-caps hover:text-ink ${active ? "text-ink" : ""} ${className}`}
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
export function ItemList({ items, layout, sort, onSort, hrefFor, leading, revealCount = 0, highlightId }: Props) {
  const { itemProps } = useRovingFocus(items.length, layout);

  const body = (item: ListItem, index: number, className: string, children: ReactNode) => {
    const href = hrefFor(item);
    const common = {
      ...itemProps(index),
      "data-item-id": item.id,
      "data-highlighted": item.id === highlightId ? "" : undefined,
      "aria-label": item.name,
      "aria-describedby": `meta-${item.id}`,
      className,
      style: index < revealCount ? ({ "--i": Math.min(index, 12) } as React.CSSProperties) : undefined,
    };
    return href ? (
      <Link href={href} {...common}>
        {children}
      </Link>
    ) : (
      <div {...common}>{children}</div>
    );
  };

  const reveal = (index: number) => (index < revealCount ? "animate-reveal" : "");

  if (layout === "grid") {
    return (
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3 px-gutter pb-8" aria-label="Items">
        {leading && <li className="col-span-full">{leading}</li>}
        {items.map((item, i) => (
          <li key={item.id}>
            {body(
              item,
              i,
              `group flex h-full flex-col gap-2 rounded-md border border-rule p-3 outline-offset-2 hover:border-rule-strong hover:bg-paper-raised focus-visible:bg-paper-raised data-highlighted:border-accent data-highlighted:bg-accent-soft ${reveal(i)}`,
              <>
                <span className="grid aspect-[4/3] place-items-center rounded-sm bg-paper-sunken">
                  <ItemIcon kind={item.kind} category={item.category} size={34} />
                </span>
                <span className="line-clamp-2 text-sm font-medium break-words">{item.name}</span>
                <span id={`meta-${item.id}`} className="text-xs text-ink-muted tabular">
                  {meta(item)}
                </span>
              </>,
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="@container pb-8">
      <div
        className="hidden grid-cols-[1fr_9rem_6.5rem] items-center gap-4 border-b border-rule px-gutter pb-2 @2xl:grid"
      >
        <SortHeader field="NAME" sort={sort} onSort={onSort} />
        <SortHeader field="MODIFIED" sort={sort} onSort={onSort} />
        <SortHeader field="SIZE" sort={sort} onSort={onSort} className="justify-self-end" />
      </div>
      <ul aria-label="Items">
        {leading && <li>{leading}</li>}
        {items.map((item, i) => (
          <li key={item.id} className="border-b border-rule">
            {body(
              item,
              i,
              `grid min-h-12 grid-cols-[1fr] items-center gap-4 px-gutter py-2 outline-offset-[-2px] hover:bg-paper-raised focus-visible:bg-accent-soft data-highlighted:bg-accent-soft data-highlighted:shadow-[inset_3px_0_0_var(--color-accent)] @2xl:grid-cols-[1fr_9rem_6.5rem] ${reveal(i)}`,
              <>
                <span className="flex min-w-0 items-center gap-3">
                  <ItemIcon kind={item.kind} category={item.category} />
                  <span className="min-w-0">
                    <span className={`block truncate ${item.kind === "FOLDER" ? "font-medium" : ""}`}>{item.name}</span>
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
          </li>
        ))}
      </ul>
    </div>
  );
}
