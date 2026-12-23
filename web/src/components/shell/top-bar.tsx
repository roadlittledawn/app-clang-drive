"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { searchHref } from "@/lib/search/syntax";
import { AccountMenu } from "./account-menu";
import { Wordmark } from "@/components/brand/wordmark";

const isTyping = (el: Element | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** How long typing pauses before the results update. */
export const SEARCH_DEBOUNCE_MS = 250;

/**
 * Search dominates the bar; "/" focuses it from anywhere. On phones search has its own tab in the
 * bottom bar, so the field shows only on the search page, in a row under the bar. Results update as you type: the first
 * keystrokes open the search page, later ones replace its query (so Back leaves search in one step).
 */
export function TopBar() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const input = useRef<HTMLInputElement>(null);
  const onSearch = pathname === "/search";
  const urlQ = onSearch ? (params.get("q") ?? "") : "";
  const [value, setValue] = useState(urlQ);
  /** The query this bar last sent, so its own navigation doesn't overwrite newer typing. */
  const [sent, setSent] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Arriving on an empty search page (the phone's Search tab): ready to type.
  useEffect(() => {
    if (onSearch && !input.current?.value) input.current?.focus();
  }, [onSearch]);

  // Follow the URL when something else changes it: a filter chip, Back, leaving search.
  const [seenQ, setSeenQ] = useState(urlQ);
  if (urlQ !== seenQ) {
    setSeenQ(urlQ);
    if (urlQ === sent) setSent(null); // our own navigation landed: typing may have moved on
    else setValue(urlQ);
  }

  const go = (q: string) => {
    clearTimeout(timer.current);
    setSent(q);
    if (onSearch) router.replace(searchHref(q));
    else if (q.trim()) router.push(searchHref(q));
  };
  const onType = (q: string) => {
    setValue(q);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go(q), SEARCH_DEBOUNCE_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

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
    <header className="flex flex-wrap items-center gap-x-3 border-b border-rule px-gutter md:h-16 md:flex-nowrap">
      <div className="flex h-16 items-center md:hidden">
        <Link href="/" className="text-2xl">
          <Wordmark />
        </Link>
      </div>
      <form
        id="global-search-form"
        role="search"
        className={`${onSearch ? "block" : "hidden"} relative order-last w-full pb-3 md:order-none md:block md:w-auto md:max-w-2xl md:min-w-0 md:flex-1 md:pb-0`}
        onSubmit={(e) => {
          e.preventDefault();
          go(value);
        }}
      >
        <label htmlFor="global-search" className="sr-only">
          Search files and folders
        </label>
        <Search
          size={17}
          aria-hidden
          className="pointer-events-none absolute top-5 left-3 -translate-y-1/2 text-ink-muted md:top-1/2"
        />
        <input
          ref={input}
          id="global-search"
          name="q"
          type="search"
          value={value}
          onChange={(e) => onType(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && value) {
              e.preventDefault();
              onType("");
            }
          }}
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
      <div className="ml-auto">
        <AccountMenu />
      </div>
    </header>
  );
}
