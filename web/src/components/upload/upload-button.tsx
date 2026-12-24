"use client";

import { ChevronDown, EyeOff, FolderUp, Upload } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { PathedFile } from "@/lib/upload/manager";
import { fromFolderPicker } from "./drop-overlay";

export interface UploadOptions {
  /** "Don't read contents" from the start (R56). */
  skipContents?: boolean;
}

/**
 * A split button: Upload picks files (several at once); the chevron opens a menu that also offers
 * a whole folder, which keeps its structure, and either one unread ("Don't read contents", R56).
 * In a folder that's already unread, the menu says so instead: everything uploaded there is.
 */
export function UploadButton({
  onFiles,
  folderUnread = false,
}: {
  onFiles: (files: (File | PathedFile)[], opts: UploadOptions) => void;
  folderUnread?: boolean;
}) {
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  /** Whether the picker that's open was chosen as unread. */
  const unread = useRef(false);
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
  const pick = (input: HTMLInputElement | null, skipContents = false) => {
    close(false);
    unread.current = skipContents;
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
        onClick={() => pick(filesInput.current)}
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
          className="absolute top-full right-0 z-30 mt-1 w-64 border border-rule-strong bg-paper-raised py-1 shadow-[0_14px_30px_-20px_oklch(20%_0.02_65/0.5)] motion-safe:animate-[reveal_160ms_var(--ease-out-quart)]"
        >
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => pick(filesInput.current)} className={item}>
            <Upload size={16} aria-hidden className="text-ink-muted" /> Files…
          </button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => pick(folderInput.current)} className={item}>
            <FolderUp size={16} aria-hidden className="text-ink-muted" /> A folder…
          </button>
          <div role="separator" className="my-1 border-t border-rule" />
          {folderUnread ? (
            <p className="flex gap-2.5 px-3 py-2 text-xs leading-snug text-ink-muted">
              <EyeOff size={14} aria-hidden className="mt-px shrink-0" /> This folder&rsquo;s contents aren&rsquo;t read, so nothing uploaded here will be.
            </p>
          ) : (
            <>
              <button type="button" role="menuitem" tabIndex={-1} onClick={() => pick(filesInput.current, true)} className={item}>
                <EyeOff size={16} aria-hidden className="text-ink-muted" /> Files, unread…
              </button>
              <button type="button" role="menuitem" tabIndex={-1} onClick={() => pick(folderInput.current, true)} className={item}>
                <EyeOff size={16} aria-hidden className="text-ink-muted" /> A folder, unread…
              </button>
              <p className="px-3 pt-1 pb-2 pl-[2.375rem] text-xs leading-snug text-ink-muted">Not searchable by their words, and never sent to AI.</p>
            </>
          )}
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
          if (files.length) onFiles(files, { skipContents: unread.current });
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
          if (files.length) onFiles(files, { skipContents: unread.current });
        }}
      />
    </div>
  );
}
