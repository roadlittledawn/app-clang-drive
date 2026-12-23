"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { TOAST_MS, type Toast, type ToastStore } from "@/lib/toast/store";
import { useOptionalToasts } from "./toast-provider";

const noToasts: readonly Toast[] = [];
const noop = () => () => {};

/**
 * Success messages as slips in the upload tray's style, newest at the bottom (nearest the tray).
 * They never take focus; screen readers hear each one through a live region that's always there.
 */
export function ToastStack() {
  const store = useOptionalToasts();
  const toasts = useSyncExternalStore(store?.subscribe ?? noop, store?.getSnapshot ?? (() => noToasts), store?.getSnapshot ?? (() => noToasts));
  const latest = toasts.at(-1);
  return (
    <>
      <div aria-live="polite" className="sr-only">
        {latest ? `${latest.text}${latest.action ? ` ${latest.action.label} is available.` : ""}` : ""}
      </div>
      {store && toasts.length > 0 && (
        <ol aria-label="Notifications" className="flex flex-col gap-2">
          {toasts.map((t) => (
            <ToastSlip key={`${t.id}-${t.version}`} toast={t} store={store} />
          ))}
        </ol>
      )}
    </>
  );
}

/** One toast: dismisses itself after 8 s, paused while hovered, focused, or the tab is hidden. */
function ToastSlip({ toast, store }: { toast: Toast; store: ToastStore }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const remaining = useRef(TOAST_MS);
  const paused = hovered || focused || hidden;

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(() => store.dismiss(toast.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [paused, store, toast.id]);

  const { action } = toast;
  return (
    <li
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          store.dismiss(toast.id);
        }
      }}
      data-paused={paused ? "" : undefined}
      className="relative flex items-center gap-3 overflow-hidden border border-rule-strong bg-paper-raised py-2 pr-2 pl-4 shadow-[0_1px_0_var(--color-rule),0_18px_40px_-24px_oklch(20%_0.02_65/0.45)] motion-safe:animate-[reveal_240ms_var(--ease-out-quart)]"
    >
      <p className="min-w-0 flex-1 py-1 text-sm text-ink">{toast.text}</p>
      {action &&
        ("href" in action ? (
          <Link href={action.href} onClick={() => store.dismiss(toast.id)} className="shrink-0 px-1 text-sm font-semibold text-accent underline-offset-4 hover:underline">
            {action.label}
          </Link>
        ) : (
          <button type="button" onClick={() => store.act(toast.id)} className="shrink-0 px-1 text-sm font-semibold text-accent underline-offset-4 hover:underline">
            {action.label}
          </button>
        ))}
      <button
        type="button"
        onClick={() => store.dismiss(toast.id)}
        aria-label="Dismiss"
        className="grid size-8 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunken hover:text-ink"
      >
        <X size={16} aria-hidden />
      </button>
      {/* Time left: an ink rule that drains along the bottom, and stops when the timer does. */}
      <span
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-accent/60 animate-[toast-timer_linear_forwards] motion-reduce:animate-none"
        style={{ animationDuration: `${TOAST_MS}ms`, animationPlayState: paused ? "paused" : "running" }}
      />
    </li>
  );
}
