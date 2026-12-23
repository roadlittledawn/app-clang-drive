"use client";

import { useEffect, useRef, useState } from "react";
import type { PathedFile } from "@/lib/upload/manager";

/**
 * What a drop or the folder picker yields: files with their folders, folders with nothing to upload
 * in them (drops only: the folder picker never reports them), and what couldn't be read.
 */
export interface Dropped {
  files: (File | PathedFile)[];
  emptyFolders?: string[];
  unreadable: string[];
}

/** System files that come along with folders and mean nothing elsewhere. */
const JUNK = new Set([".ds_store", "thumbs.db", "desktop.ini"]);
export const isJunk = (name: string) => JUNK.has(name.toLowerCase()) || name.startsWith("._");

// The File and Directory Entries API, as much of it as this uses.
interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}
interface FileEntry extends Entry {
  file(ok: (f: File) => void, fail: (e: unknown) => void): void;
}
interface DirectoryEntry extends Entry {
  createReader(): { readEntries(ok: (entries: Entry[]) => void, fail: (e: unknown) => void): void };
}

/**
 * The entries of a drop. Must run inside the drop event: the browser empties the DataTransfer
 * once the handler returns, while walking the folders is asynchronous.
 */
export function takeEntries(data: DataTransfer): Entry[] | File[] {
  const items = Array.from(data.items ?? []).filter((i) => i.kind === "file");
  const entries = items.map((i) => i.webkitGetAsEntry?.() as Entry | null | undefined);
  if (items.length && entries.every((e) => e)) return entries as Entry[];
  return Array.from(data.files ?? []);
}

/** Walks dropped folders (to any depth) into files with their relative folder paths. */
export async function collectFiles(taken: Entry[] | File[]): Promise<Dropped> {
  const out: Required<Dropped> = { files: [], emptyFolders: [], unreadable: [] };
  /** Walks one entry; returns how many files, empty folders and unreadable paths it recorded. */
  const walk = async (entry: Entry, folders: string): Promise<number> => {
    const path = folders ? `${folders}/${entry.name}` : entry.name;
    try {
      if (entry.isFile) {
        if (isJunk(entry.name)) return 0;
        const file = await new Promise<File>((ok, fail) => (entry as FileEntry).file(ok, fail));
        out.files.push(folders ? { file, relativePath: folders } : file);
        return 1;
      }
      if (entry.isDirectory) {
        let found = 0;
        const reader = (entry as DirectoryEntry).createReader();
        // readEntries returns a batch at a time (about 100 in Chrome) until an empty one.
        for (;;) {
          const batch = await new Promise<Entry[]>((ok, fail) => reader.readEntries(ok, fail));
          if (batch.length === 0) break;
          for (const child of batch) found += await walk(child, path);
        }
        // Nothing to upload anywhere below: keep the folder itself. (Its parents come with it.)
        if (found === 0) {
          out.emptyFolders.push(path);
          return 1;
        }
        return found;
      }
    } catch {
      out.unreadable.push(path);
      return 1; // reported, so its parent isn't mistaken for empty
    }
    return 0;
  };
  for (const t of taken) {
    if (t instanceof File) {
      if (!isJunk(t.name)) out.files.push(t);
    } else {
      await walk(t, "");
    }
  }
  return out;
}

/** Files from the folder picker (`webkitdirectory`): each knows its path, "Trip/Day 1/img.jpg". */
export function fromFolderPicker(files: File[]): (File | PathedFile)[] {
  return files
    .filter((f) => !isJunk(f.name))
    .map((file) => {
      const folders = (file.webkitRelativePath || "").split("/").slice(0, -1).join("/");
      return folders ? { file, relativePath: folders } : file;
    });
}

const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;

/**
 * While files are dragged over the window, the current folder becomes the drop target: a paper
 * wash with the folder's name set large ("Drop into Letters"). Files and whole folders.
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
      const taken = takeEntries(e.dataTransfer!);
      void collectFiles(taken).then((dropped) => drop.current(dropped));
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
