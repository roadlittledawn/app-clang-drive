"use client";

import { ChevronDown, FolderUp, Upload } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { PathedFile } from "@/lib/upload/manager";
import { fromFolderPicker } from "./drop-overlay";

/**
 * A split button: Upload picks files (several at once); the chevron opens a menu that also offers
 * a whole folder, which keeps its structure.
 */
export function UploadButton({ onFiles }: { onFiles: (files: (File | PathedFile)[]) => void }) {
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // React doesn't know webkitdirectory; set it on the element.
  useEffect(() => {
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, []);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node) && !toggle.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) toggle.current?.focus();
  };
  const pick = (input: HTMLInputElement | null) => {
    close(false);
    input?.click();
  };
  const onMenuKey = (e: KeyboardEvent) => {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === "Tab") {
      close(false);
    }
  };

  const item = "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-ink hover:bg-paper-sunken focus-visible:bg-paper-sunken";
  return (
    <div className="relative flex">
      <button
        type="button"
        onClick={() => filesInput.current?.click()}
        className="inline-flex h-10 items-center gap-2 rounded-l-md bg-accent pr-3 pl-4 text-sm font-semibold text-on-accent hover:bg-accent-strong"
      >
        <Upload size={17} aria-hidden /> Upload
      </button>
      <button
        ref={toggle}
        type="button"
        aria-label="More upload options"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
        className="grid h-10 w-9 place-items-center rounded-r-md border-l border-on-accent/30 bg-accent text-on-accent hover:bg-accent-strong"
      >
        <ChevronDown size={16} aria-hidden />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label="Upload"
          onKeyDown={onMenuKey}
          className="absolute top-full right-0 z-30 mt-1 w-56 border border-rule-strong bg-paper-raised py-1 shadow-[0_14px_30px_-20px_oklch(20%_0.02_65/0.5)] motion-safe:animate-[reveal_160ms_var(--ease-out-quart)]"
        >
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => pick(filesInput.current)} className={item}>
            <Upload size={16} aria-hidden className="text-ink-muted" /> Files…
          </button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => pick(folderInput.current)} className={item}>
            <FolderUp size={16} aria-hidden className="text-ink-muted" /> A folder…
          </button>
        </div>
      )}
      <input
        ref={filesInput}
        type="file"
        multiple
        hidden
        aria-label="Choose files to upload"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <input
        ref={folderInput}
        type="file"
        multiple
        hidden
        aria-label="Choose a folder to upload"
        onChange={(e) => {
          const files = fromFolderPicker(Array.from(e.target.files ?? []));
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}
