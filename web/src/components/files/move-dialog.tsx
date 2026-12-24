"use client";

import { ArrowUp, ChevronRight, Folder } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useFolder } from "@/lib/hooks/folder";
import { useMoveItems } from "@/lib/hooks/items";

export interface MoveSubject {
  id: string;
  name: string;
  kind: string;
  parentId: string | null;
}

interface Place {
  id: string | null;
  name: string;
}

const NAME_ASC = { field: "NAME", direction: "ASC" } as const;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Couldn't move it.");

/**
 * "Move to…": browse the drive's folders and move here. The keyboard way to move (N7): arrows
 * pick a folder, Enter or → opens it, Backspace or ← goes up, and "Move here" moves.
 */
export function MoveDialog({
  items,
  driveId,
  driveName,
  start,
  onClose,
  onMoved,
}: {
  items: MoveSubject[];
  driveId: string;
  driveName: string;
  /** Where browsing starts: the folders from the root down to the current one. */
  start: Place[];
  onClose: () => void;
  onMoved?: (destination: Place) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [trail, setTrail] = useState<Place[]>([{ id: null, name: driveName }, ...start.filter((p) => p.id !== null)]);
  const here = trail[trail.length - 1]!;
  const folder = useFolder(driveId, here.id ?? undefined, NAME_ASC);
  const move = useMoveItems();
  const [error, setError] = useState<string>();
  const movingIds = new Set(items.map((i) => i.id));
  const folders = (folder.data?.pages.flatMap((p) => p.items) ?? []).filter((i) => i.kind === "FOLDER" && !movingIds.has(i.id));
  const alreadyHere = items.every((i) => i.parentId === here.id);
  const what = items.length === 1 ? `“${items[0]!.name}”` : `${items.length} items`;

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (typeof el.showModal === "function" && !el.open) el.showModal();
    else el.setAttribute("open", "");
  }, []);

  const go = (next: Place[]) => {
    setTrail(next);
    setError(undefined);
    requestAnimationFrame(() => (list.current?.querySelector<HTMLElement>("button") ?? dialog.current?.querySelector<HTMLElement>("[data-move-here]"))?.focus());
  };
  const up = () => trail.length > 1 && go(trail.slice(0, -1));

  async function submit() {
    setError(undefined);
    try {
      await move.mutateAsync({ ids: items.map((i) => i.id), driveId, parentId: here.id });
      onMoved?.(here);
      onClose();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  const onListKey = (e: KeyboardEvent) => {
    const buttons = Array.from(list.current?.querySelectorAll<HTMLElement>("button") ?? []);
    const i = buttons.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      buttons[Math.min(buttons.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    } else if (e.key === "ArrowRight" && i >= 0) {
      e.preventDefault();
      buttons[i]!.click();
    } else if (e.key === "ArrowLeft" || e.key === "Backspace") {
      e.preventDefault();
      up();
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="move-heading"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] border border-rule-strong bg-paper-raised p-0 text-ink shadow-[0_24px_60px_-28px_oklch(20%_0.02_65/0.6)] backdrop:bg-ink/30"
    >
      <div className="px-6 pt-6">
        <h2 id="move-heading" className="font-display text-2xl leading-tight">
          Move {what}
        </h2>
        <nav aria-label="Destination" className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={up}
            disabled={trail.length === 1}
            aria-label="Up one folder"
            className="grid size-8 shrink-0 place-items-center rounded-sm border border-rule-strong text-ink hover:bg-paper-sunken disabled:opacity-40"
          >
            <ArrowUp size={15} aria-hidden />
          </button>
          <ol className="flex min-w-0 flex-wrap items-center gap-x-1 text-sm text-ink-muted">
            {trail.map((p, i) => (
              <li key={p.id ?? "root"} className="flex min-w-0 items-center gap-1">
                {i === trail.length - 1 ? (
                  <span aria-current="location" className="truncate font-medium text-ink">
                    {p.name}
                  </span>
                ) : (
                  <button type="button" onClick={() => go(trail.slice(0, i + 1))} className="truncate underline-offset-4 hover:text-ink hover:underline">
                    {p.name}
                  </button>
                )}
                {i < trail.length - 1 && <span aria-hidden>/</span>}
              </li>
            ))}
          </ol>
        </nav>
      </div>

      <div className="mt-3 h-72 overflow-y-auto border-y border-rule">
        {folder.isPending ? (
          <p className="px-6 py-4 text-sm text-ink-muted">Loading…</p>
        ) : folder.isError ? (
          <p className="px-6 py-4 text-sm text-signal">{messageOf(folder.error)}</p>
        ) : folders.length === 0 ? (
          <p className="px-6 py-4 text-sm text-ink-muted">No folders in here. Move it here, or go up.</p>
        ) : (
          <ul ref={list} onKeyDown={onListKey} aria-label={`Folders in ${here.name}`}>
            {folders.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => go([...trail, { id: f.id, name: f.name }])}
                  className="flex w-full items-center gap-3 px-6 py-2.5 text-left text-sm hover:bg-paper-sunken focus-visible:bg-accent-soft"
                >
                  <Folder size={17} aria-hidden className="shrink-0 fill-accent-soft text-accent" />
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <ChevronRight size={15} aria-hidden className="text-ink-muted" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {folder.hasNextPage && (
          <button type="button" onClick={() => folder.fetchNextPage()} className="px-6 py-3 text-sm text-accent underline underline-offset-4">
            Show more
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <p className="min-w-0 text-sm text-ink-muted">
          {error ? (
            <span role="alert" className="text-signal">
              {error}
            </span>
          ) : alreadyHere ? (
            "It's already here."
          ) : (
            <>
              Into <strong className="font-medium text-ink">{here.name}</strong>
            </>
          )}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-md px-3 text-sm text-ink hover:bg-paper-sunken">
            Cancel
          </button>
          <button
            type="button"
            data-move-here
            onClick={() => void submit()}
            disabled={alreadyHere || move.isPending}
            className="inline-flex h-9 items-center rounded-md bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50"
          >
            {move.isPending ? "Moving…" : "Move here"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
