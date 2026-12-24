"use client";

import { Check, ChevronDown, EyeOff, RotateCw, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { ItemIcon } from "@/components/files/item-icon";
import { formatBytes } from "@/lib/format";
import { isActive, type UploadEntry, type UploadManager } from "@/lib/upload/manager";

const CATEGORY_BY_EXT: Record<string, string> = {
  jpg: "image", jpeg: "image", png: "image", gif: "image", heic: "image", webp: "image", tif: "image", tiff: "image",
  pdf: "pdf", doc: "document", docx: "document", txt: "text", md: "text",
  xls: "spreadsheet", xlsx: "spreadsheet", csv: "spreadsheet", ppt: "presentation", pptx: "presentation", key: "presentation",
  mp4: "video", mov: "video", m4v: "video", mp3: "audio", m4a: "audio", wav: "audio", zip: "archive",
};
const categoryOf = (name: string) => CATEGORY_BY_EXT[name.split(".").pop()?.toLowerCase() ?? ""];

/** "Uploading 3 of 10", "10 uploaded", "2 couldn't upload". */
export function summarize(entries: readonly UploadEntry[]): string {
  const files = entries.length;
  const active = entries.filter(isActive).length;
  const failed = entries.filter((e) => e.status === "failed").length;
  const done = entries.filter((e) => e.status === "done").length;
  if (active) return `Uploading ${files - active + 1} of ${files}`;
  if (failed) return `${failed} couldn't upload`;
  if (done) return `${done} uploaded`;
  return "Uploads cancelled";
}

/**
 * The upload tray: a ledger slip in the bottom dock (bottom right; above the bottom bar on phones), one
 * line per file with an ink rule for progress. Screen readers hear files finish and fail, not
 * every percent.
 */
export function UploadTray({ manager, entries }: { manager: UploadManager; entries: readonly UploadEntry[] }) {
  const [open, setOpen] = useState(true);
  const listId = useId();
  const announcement = useAnnouncements(manager);
  if (entries.length === 0) return <div aria-live="polite" className="sr-only" />;

  const total = entries.reduce((n, e) => n + (e.status === "cancelled" ? 0 : e.size), 0);
  const loaded = entries.reduce((n, e) => n + (e.status === "cancelled" ? 0 : e.loaded), 0);
  const busy = entries.some(isActive);
  const failed = entries.filter((e) => manager.canRetry(e.id)).length;

  return (
    <>
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <section
        aria-label="Uploads"
        className="flex max-h-[60dvh] flex-col border border-rule-strong bg-paper-raised shadow-[0_1px_0_var(--color-rule),0_18px_40px_-24px_oklch(20%_0.02_65/0.45)] motion-safe:animate-[reveal_240ms_var(--ease-out-quart)]"
      >
        <header className="flex items-center gap-3 border-b border-rule px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg italic leading-tight text-ink">{summarize(entries)}</h2>
            {busy && (
              <p className="tabular text-xs text-ink-muted">
                {entries.some((e) => e.waiting) ? "Paused: you're offline. It'll carry on when you reconnect." : `${formatBytes(loaded)} of ${formatBytes(total)}`}
              </p>
            )}
          </div>
          {failed > 1 && (
            <button type="button" onClick={() => manager.retryAll()} className="text-sm font-medium text-accent underline-offset-4 hover:underline">
              Retry all
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls={listId}
            aria-label={open ? "Collapse uploads" : "Expand uploads"}
            className="grid size-8 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunken hover:text-ink"
          >
            <ChevronDown size={18} aria-hidden className={`transition-transform duration-200 ${open ? "" : "rotate-180"}`} />
          </button>
          {!busy && (
            <button
              type="button"
              onClick={() => manager.clearFinished()}
              aria-label="Close uploads"
              className="grid size-8 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunken hover:text-ink"
            >
              <X size={18} aria-hidden />
            </button>
          )}
        </header>
        {/* Collapses by animating grid rows, not height. */}
        <div id={listId} className={`grid min-h-0 transition-[grid-template-rows] duration-300 ease-[var(--ease-out-quart)] ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
          <ul className="min-h-0 overflow-y-auto overscroll-contain" inert={!open}>
            {entries.map((e) => (
              <UploadRow key={e.id} entry={e} manager={manager} />
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}

function UploadRow({ entry: e, manager }: { entry: UploadEntry; manager: UploadManager }) {
  const fraction = e.size ? Math.min(1, e.loaded / e.size) : e.status === "done" ? 1 : 0;
  const failed = e.status === "failed";
  const status = statusText(e, fraction);
  return (
    <li className="relative flex items-center gap-3 border-b border-rule px-4 py-2.5 last:border-b-0">
      <ItemIcon kind="FILE" category={categoryOf(e.name)} />
      <div className="min-w-0 flex-1">
        <p className={`flex items-center gap-1.5 text-sm ${e.status === "cancelled" ? "text-ink-muted line-through" : "text-ink"}`}>
          <span className="truncate">{e.name}</span>
          {e.unread && (
            <span title="Contents not read for search or AI" className="shrink-0 text-ink-muted">
              <EyeOff size={13} aria-hidden />
              <span className="sr-only">(contents not read)</span>
            </span>
          )}
        </p>
        <p className={`tabular truncate text-xs ${failed ? "text-signal" : "text-ink-muted"}`}>{status}</p>
      </div>
      {e.status === "done" && <Check size={18} aria-label="Uploaded" className="shrink-0 text-accent" />}
      {failed && manager.canRetry(e.id) && (
        <button
          type="button"
          onClick={() => manager.retry(e.id)}
          aria-label={`Retry ${e.name}`}
          className="grid size-8 shrink-0 place-items-center rounded-sm text-accent hover:bg-accent-soft"
        >
          <RotateCw size={16} aria-hidden />
        </button>
      )}
      {(isActive(e) || (failed && manager.canRetry(e.id))) && (
        <button
          type="button"
          onClick={() => void manager.cancel(e.id)}
          aria-label={`Cancel ${e.name}`}
          className="grid size-8 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunken hover:text-ink"
        >
          <X size={16} aria-hidden />
        </button>
      )}
      {/* Progress: an ink rule drawn along the line's baseline. */}
      {(e.status === "uploading" || e.status === "queued") && (
        <span
          role="progressbar"
          aria-label={`Uploading ${e.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.floor(fraction * 100)}
          className="absolute inset-x-0 bottom-[-1px] h-0.5 origin-left bg-accent transition-transform duration-300 ease-linear"
          style={{ transform: `scaleX(${fraction})` }}
        />
      )}
    </li>
  );
}

function statusText(e: UploadEntry, fraction: number): string | undefined {
  const percent = Math.floor(fraction * 100);
  switch (e.status) {
    case "queued":
      return "Waiting";
    case "uploading":
      return e.waiting ? `Waiting for connection… ${percent}% sent` : `${percent}% · ${formatBytes(e.loaded)} of ${formatBytes(e.size)}`;
    case "done":
      return `In ${[e.destination.folderName, ...(e.relativePath?.split("/") ?? [])].join(" / ")}`;
    case "cancelled":
      return "Cancelled";
    default:
      return e.error;
  }
}

/** What the live region says: each file as it finishes or fails, and the batch when it's over. */
function useAnnouncements(manager: UploadManager): string {
  const seen = useRef(new Map<string, string>());
  const [message, setMessage] = useState("");
  useEffect(
    () =>
      manager.subscribe(() => {
        const entries = manager.getSnapshot();
        const said: string[] = [];
        for (const e of entries) {
          if (seen.current.get(e.id) === e.status) continue;
          seen.current.set(e.id, e.status);
          if (e.status === "done") said.push(`Uploaded ${e.name}.`);
          if (e.status === "failed") said.push(`Couldn't upload ${e.name}: ${e.error}`);
        }
        if (said.length && entries.length > 1 && !entries.some(isActive)) said.push(`${summarize(entries)}.`);
        if (said.length) setMessage(said.join(" "));
      }),
    [manager],
  );
  return message;
}
