"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { AccountMenu } from "./account-menu";

const isTyping = (el: Element | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** Search dominates the bar; "/" focuses it from anywhere. */
export function TopBar() {
  const router = useRouter();
  const params = useSearchParams();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(document.activeElement)) {
        e.preventDefault();
        input.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="flex h-16 items-center gap-3 border-b border-rule px-gutter">
      <Link href="/" className="font-display text-xl italic leading-none md:hidden">
        Clang Drive
      </Link>
      <form
        role="search"
        className="relative min-w-0 flex-1 md:max-w-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          const q = input.current?.value.trim();
          if (q) router.push(`/search?q=${encodeURIComponent(q)}`);
        }}
      >
        <label htmlFor="global-search" className="sr-only">
          Search files and folders
        </label>
        <Search size={17} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
        <input
          ref={input}
          id="global-search"
          name="q"
          type="search"
          defaultValue={params.get("q") ?? ""}
          placeholder="Search names, people, places, text…"
          autoComplete="off"
          className="h-10 w-full rounded-md border border-rule-strong bg-paper-raised pr-10 pl-9 text-base text-ink placeholder:text-ink-muted"
        />
        <kbd
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded-sm border border-rule px-1.5 text-xs text-ink-muted md:block"
        >
          /
        </kbd>
      </form>
      <AccountMenu />
    </header>
  );
}
