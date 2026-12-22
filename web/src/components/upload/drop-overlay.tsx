"use client";

import { useEffect, useRef, useState } from "react";

/** Files from a drop. Folders are listed apart (folder upload keeps their structure; see task 15). */
export interface Dropped {
  files: File[];
  folders: string[];
}

export function readDrop(data: DataTransfer): Dropped {
  const files: File[] = [];
  const folders: string[] = [];
  const items = Array.from(data.items ?? []);
  if (items.length === 0) return { files: Array.from(data.files), folders };
  for (const item of items) {
    if (item.kind !== "file") continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry?.isDirectory) {
      folders.push(entry.name);
      continue;
    }
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  return { files, folders };
}

const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;

/**
 * While files are dragged over the window, the current folder becomes the drop target: a paper
 * wash with the folder's name set large ("Drop into Letters").
 */
export function DropOverlay({ folderName, onDrop }: { folderName: string; onDrop: (dropped: Dropped) => void }) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const drop = useRef(onDrop);
  useEffect(() => {
    drop.current = onDrop;
  });

  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
    };
    const onDropEvent = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      drop.current(readDrop(e.dataTransfer!));
    };
    const reset = () => {
      depth.current = 0;
      setOver(false);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", onDropEvent);
    window.addEventListener("dragend", reset);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", onDropEvent);
      window.removeEventListener("dragend", reset);
    };
  }, []);

  if (!over) return null;
  return (
    <div
      aria-hidden
      data-testid="drop-overlay"
      className="pointer-events-none fixed inset-0 z-40 bg-[color-mix(in_oklch,var(--color-paper)_88%,transparent)] p-3 motion-safe:animate-[reveal_180ms_var(--ease-out-quart)] md:p-5"
    >
      <div className="flex h-full flex-col justify-end border border-dashed border-accent px-[clamp(1.5rem,5vw,4rem)] py-[clamp(2rem,8vh,5rem)]">
        <p className="label-caps text-accent">Upload</p>
        <p className="mt-2 max-w-[18ch] font-display text-[clamp(2.4rem,1.6rem+4vw,5.5rem)] leading-[0.95] tracking-tight text-ink">
          Drop into <em className="text-accent">{folderName}</em>
        </p>
      </div>
    </div>
  );
}
