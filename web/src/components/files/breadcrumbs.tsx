"use client";

import Link from "next/link";
import { useState } from "react";
import { ITEM_DRAG_TYPE } from "@/lib/items/labels";

export interface Crumb {
  label: string;
  href: string;
  /** The folder it stands for (null = the drive's root), so items can be dragged onto it. */
  folderId?: string | null;
}

/** Drive › folder › … › current. Long paths collapse their middle behind "…" until clicked. */
export function Breadcrumbs({ crumbs, onDropItem }: { crumbs: Crumb[]; onDropItem?: (crumb: Crumb, draggedId: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [over, setOver] = useState<string>();
  const dropProps = (c: Crumb) =>
    onDropItem && c.folderId !== undefined
      ? {
          "data-drop-target": over === c.href ? "" : undefined,
          onDragOver: (e: React.DragEvent) => {
            if (!e.dataTransfer.types.includes(ITEM_DRAG_TYPE)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setOver(c.href);
          },
          onDragLeave: () => setOver((o) => (o === c.href ? undefined : o)),
          onDrop: (e: React.DragEvent) => {
            setOver(undefined);
            const id = e.dataTransfer.getData(ITEM_DRAG_TYPE);
            if (!id) return;
            e.preventDefault();
            onDropItem(c, id);
          },
        }
      : {};
  const collapse = !expanded && crumbs.length > 4;
  const shown = collapse ? [crumbs[0]!, null, ...crumbs.slice(-2)] : crumbs;

  return (
    <nav aria-label="Breadcrumb" className="px-gutter pt-6">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink-muted">
        {shown.map((c, i) => {
          const last = i === shown.length - 1;
          return (
            <li key={c ? c.href : "more"} className="flex min-w-0 items-center gap-1.5">
              {c === null ? (
                <button type="button" onClick={() => setExpanded(true)} aria-label="Show full path" className="px-1 hover:text-ink">
                  …
                </button>
              ) : last ? (
                <span aria-current="page" className="max-w-[16rem] truncate text-ink">
                  {c.label}
                </span>
              ) : (
                <Link
                  href={c.href}
                  {...dropProps(c)}
                  className="max-w-[14rem] truncate rounded-sm underline-offset-4 hover:text-ink hover:underline data-drop-target:bg-accent-soft data-drop-target:text-accent-strong data-drop-target:outline-2 data-drop-target:outline-accent"
                >
                  {c.label}
                </Link>
              )}
              {!last && <span aria-hidden>/</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
