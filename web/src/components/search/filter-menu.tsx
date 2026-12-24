"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export interface MenuOption {
  label: string;
  /** Selected options show a check. */
  selected?: boolean;
  onSelect: () => void;
}

/** A filter chip that opens a menu of choices (type, owner, location, date). */
export function FilterMenu({ label, active, options }: { label: string; active: boolean; options: MenuOption[] }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const items = menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]');
    (Array.from(items ?? []).find((el) => el.getAttribute("aria-checked") === "true") ?? items?.[0])?.focus();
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
  const onMenuKey = (e: KeyboardEvent) => {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Tab") {
      close(false);
    }
  };

  return (
    <div className="relative">
      <button
        ref={toggle}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
        className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm ${
          active ? "border-accent bg-accent-soft text-accent-strong" : "border-rule-strong text-ink hover:bg-paper-sunken"
        }`}
      >
        {label}
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className="absolute top-full left-0 z-30 mt-1 max-h-80 w-60 overflow-y-auto border border-rule-strong bg-paper-raised py-1 shadow-[0_14px_30px_-20px_oklch(20%_0.02_65/0.5)] motion-safe:animate-[reveal_160ms_var(--ease-out-quart)]"
        >
          {options.map((o) => (
            <button
              key={o.label}
              type="button"
              role="menuitemradio"
              aria-checked={!!o.selected}
              tabIndex={-1}
              onClick={() => {
                close();
                o.onSelect();
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink hover:bg-paper-sunken focus-visible:bg-paper-sunken"
            >
              <Check size={15} aria-hidden className={o.selected ? "text-accent" : "invisible"} />
              <span className="truncate">{o.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
