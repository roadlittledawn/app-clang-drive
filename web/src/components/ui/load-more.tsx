"use client";

import { useEffect, useRef } from "react";

/** "Show more", clicked automatically when it scrolls into view. */
export function LoadMore({ onMore, loading }: { onMore: () => void; loading: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) onMore();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [onMore]);
  return (
    <div className="px-gutter pb-10">
      <button ref={ref} type="button" onClick={onMore} disabled={loading} className="text-sm text-accent underline underline-offset-4">
        {loading ? "Loading…" : "Show more"}
      </button>
    </div>
  );
}
