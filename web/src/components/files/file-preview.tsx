"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, ExternalLink, Info, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { formatBytes } from "@/lib/format";
import { downloadFile, previewUrlKey, useFileSource, usePreviewUrl } from "@/lib/hooks/download";
import { typeLabel } from "@/lib/items/labels";
import { previewKind, tooBigToPreview } from "@/lib/items/preview";
import { ItemIcon } from "./item-icon";
import { WordPreview } from "./word-preview";

const MarkdownView = dynamic(() => import("./markdown-view"), { loading: () => <p className="text-ink-muted">Loading…</p> });

export interface PreviewItem {
  id: string;
  name: string;
  kind: "FILE" | "FOLDER";
  ext?: string | null;
  size?: number | null;
  category?: string | null;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

/**
 * A file, full screen (R22): images, PDFs, video, audio, text, markdown and Word files in the browser; other
 * types offer a download (R20). ← and → step through the folder's files; Esc closes.
 */
export function FilePreview({
  item,
  files,
  onNavigate,
  onClose,
  onDetails,
}: {
  item: PreviewItem;
  /** The folder's files, in listing order, for ← and →. */
  files: PreviewItem[];
  onNavigate: (id: string) => void;
  onClose: () => void;
  /** Left out where there are no details to show (a public link). */
  onDetails?: (id: string) => void;
}) {
  const source = useFileSource();
  const dialog = useRef<HTMLDialogElement>(null);
  const kind = previewKind(item);
  const index = files.findIndex((f) => f.id === item.id);
  const prev = index > 0 ? files[index - 1] : undefined;
  const next = index >= 0 && index < files.length - 1 ? files[index + 1] : undefined;
  const [downloadError, setDownloadError] = useState<string>();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (typeof el.showModal === "function" && !el.open) el.showModal();
    else el.setAttribute("open", "");
  }, []);

  const download = async () => {
    setDownloadError(undefined);
    try {
      await downloadFile(item.id, undefined, source);
    } catch (err) {
      setDownloadError(messageOf(err));
    }
  };

  const iconButton = "grid size-10 place-items-center rounded-md text-[oklch(92%_0.01_80)] hover:bg-white/10 disabled:opacity-30";
  return (
    <dialog
      ref={dialog}
      aria-label={`Preview: ${item.name}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        const inMedia = e.target instanceof HTMLMediaElement || (e.target as HTMLElement).closest?.("input, textarea");
        if (inMedia || e.altKey || e.metaKey || e.ctrlKey) return;
        if (e.key === "ArrowLeft" && prev) onNavigate(prev.id);
        else if (e.key === "ArrowRight" && next) onNavigate(next.id);
      }}
      className="m-0 flex h-dvh max-h-none w-screen max-w-none flex-col bg-[oklch(16%_0.008_70/0.97)] p-0 text-[oklch(92%_0.01_80)] backdrop:bg-transparent"
    >
      <header className="flex items-center gap-2 px-3 py-2 sm:px-4">
        <span className="shrink-0">
          <ItemIcon kind={item.kind} category={item.category} size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-medium">{item.name}</h2>
          <p className="truncate text-xs opacity-70">
            {typeLabel(item)} · {formatBytes(item.size)}
            {index >= 0 && files.length > 1 && ` · ${index + 1} of ${files.length}`}
          </p>
        </div>
        <button type="button" onClick={() => prev && onNavigate(prev.id)} disabled={!prev} aria-label="Previous file" aria-keyshortcuts="ArrowLeft" className={iconButton}>
          <ChevronLeft size={20} aria-hidden />
        </button>
        <button type="button" onClick={() => next && onNavigate(next.id)} disabled={!next} aria-label="Next file" aria-keyshortcuts="ArrowRight" className={iconButton}>
          <ChevronRight size={20} aria-hidden />
        </button>
        <button type="button" onClick={() => void download()} aria-label="Download" title="Download" className={iconButton}>
          <Download size={19} aria-hidden />
        </button>
        {onDetails && (
          <button type="button" onClick={() => onDetails(item.id)} aria-label="Details" title="Details" className={`${iconButton} hidden sm:grid`}>
            <Info size={19} aria-hidden />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close preview" className={iconButton} autoFocus>
          <X size={20} aria-hidden />
        </button>
      </header>
      {downloadError && (
        <p role="alert" className="px-4 pb-2 text-sm text-[oklch(78%_0.12_42)]">
          {downloadError}
        </p>
      )}
      <div className="flex min-h-0 flex-1 items-center justify-center px-2 pb-2 sm:px-6 sm:pb-6">
        {kind ? (
          <PreviewBody key={item.id} item={item} kind={kind} onDownload={download} onClose={onClose} />
        ) : (
          <NoPreview item={item} onDownload={download} reason={tooBigToPreview(item) ? "This file is too big to preview" : undefined} />
        )}
      </div>
    </dialog>
  );
}

function NoPreview({ item, onDownload, reason }: { item: PreviewItem; onDownload: () => void; reason?: ReactNode }) {
  return (
    <div className="max-w-sm text-center">
      <div className="mx-auto mb-4 grid size-20 place-items-center rounded-md bg-white/5">
        <ItemIcon kind={item.kind} category={item.category} size={40} />
      </div>
      <p className="font-display text-xl italic">{reason ?? "No preview for this kind of file"}</p>
      <button
        type="button"
        onClick={onDownload}
        className="mt-4 inline-flex h-10 items-center gap-2 rounded-md bg-[oklch(92%_0.01_80)] px-4 text-sm font-semibold text-[oklch(20%_0.01_70)] hover:bg-white"
      >
        <Download size={17} aria-hidden /> Download
      </button>
    </div>
  );
}

function PreviewBody({
  item,
  kind,
  onDownload,
  onClose,
}: {
  item: PreviewItem;
  kind: NonNullable<ReturnType<typeof previewKind>>;
  onDownload: () => void;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const source = useFileSource();
  const link = usePreviewUrl(item.id);
  const [failed, setFailed] = useState(false);
  const resumeAt = useRef<{ time: number; playing: boolean }>(undefined);
  const lastRefresh = useRef(0);

  if (link.isPending) return <p className="opacity-70">Loading…</p>;
  if (link.isError) return <NoPreview item={item} onDownload={onDownload} reason={`Couldn't load it: ${messageOf(link.error)}`} />;
  if (failed) {
    const reason = kind === "word" ? "Couldn't read this file. It may be damaged or password-protected." : "This browser can't show this file";
    return <NoPreview item={item} onDownload={onDownload} reason={reason} />;
  }
  const url = link.data.url;

  // A link lapses after 15 minutes; a long video asks for more bytes later. Get a fresh link once
  // and carry on from the same spot. A second failure soon after means the file itself won't play.
  const onMediaError = (e: SyntheticEvent<HTMLMediaElement>) => {
    const el = e.currentTarget;
    if (Date.now() - lastRefresh.current < 60_000) return setFailed(true);
    lastRefresh.current = Date.now();
    resumeAt.current = { time: el.currentTime, playing: !el.paused };
    void client.invalidateQueries({ queryKey: previewUrlKey(source, item.id) });
  };
  const onLoaded = (e: SyntheticEvent<HTMLMediaElement>) => {
    const r = resumeAt.current;
    if (!r) return;
    resumeAt.current = undefined;
    e.currentTarget.currentTime = r.time;
    if (r.playing) void e.currentTarget.play().catch(() => {});
  };

  switch (kind) {
    case "image":
      // eslint-disable-next-line @next/next/no-img-element -- a private, short-lived S3 link: next/image can't optimize it
      return <img src={url} alt={item.name} onError={() => setFailed(true)} className="max-h-full max-w-full object-contain" />;
    case "video":
      return <video src={url} controls playsInline preload="metadata" onError={onMediaError} onLoadedMetadata={onLoaded} className="max-h-full max-w-full" />;
    case "audio":
      return (
        <div className="w-full max-w-lg text-center">
          <div className="mx-auto mb-6 grid size-24 place-items-center rounded-md bg-white/5">
            <ItemIcon kind="FILE" category="audio" size={44} />
          </div>
          <audio src={url} controls preload="metadata" onError={onMediaError} onLoadedMetadata={onLoaded} className="w-full" />
        </div>
      );
    case "pdf":
      return (
        <div className="flex h-full w-full max-w-5xl flex-col gap-2">
          <iframe src={url} title={item.name} className="min-h-0 w-full flex-1 rounded-sm bg-white" />
          {/* Phone browsers often show only a PDF's first page in a frame. */}
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 self-center text-sm underline underline-offset-4 opacity-80 hover:opacity-100">
            <ExternalLink size={14} aria-hidden /> Open in a new tab
          </a>
        </div>
      );
    case "text":
    case "markdown":
      return <TextPreview url={url} markdown={kind === "markdown"} onFail={() => setFailed(true)} />;
    case "word":
      return <WordPreview url={url} name={item.name} onFail={() => setFailed(true)} onClose={onClose} />;
  }
}

function TextPreview({ url, markdown, onFail }: { url: string; markdown: boolean; onFail: () => void }) {
  const [text, setText] = useState<string>();
  const fail = useEffectEvent(onFail);
  useEffect(() => {
    let live = true;
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => live && setText(t))
      .catch(() => live && fail());
    return () => {
      live = false;
    };
  }, [url]);
  if (text === undefined) return <p className="opacity-70">Loading…</p>;
  return (
    <div className="h-full w-full max-w-3xl overflow-y-auto rounded-sm bg-paper p-6 text-ink sm:p-10">
      {markdown ? <MarkdownView source={text} /> : <pre className="text-sm leading-relaxed break-words whitespace-pre-wrap">{text}</pre>}
    </div>
  );
}
