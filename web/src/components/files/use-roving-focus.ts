"use client";

import { useCallback, useRef, useState, type KeyboardEvent } from "react";

/** How many items share the first row, measured from layout (1 in a list). */
function measureColumns(els: (HTMLElement | null)[]): number {
  const first = els[0]?.getBoundingClientRect().top;
  if (first === undefined) return 1;
  let n = 0;
  for (const el of els) {
    if (!el || el.getBoundingClientRect().top !== first) break;
    n++;
  }
  return Math.max(1, n);
}

/**
 * Roving focus for a list or grid: one Tab stop, arrows move it (left/right only in a grid, where
 * up/down move by a whole row), Home/End jump to the ends.
 */
export function useRovingFocus(count: number, layout: "list" | "grid") {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLElement | null)[]>([]);
  const current = Math.min(active, Math.max(0, count - 1));

  const move = useCallback((to: number) => {
    const el = refs.current[to];
    if (!el) return;
    setActive(to);
    el.focus();
  }, []);

  const onKeyDown = useCallback(
    (e: KeyboardEvent, index: number) => {
      const cols = layout === "grid" ? measureColumns(refs.current.slice(0, count)) : 1;
      const last = count - 1;
      let to: number | undefined;
      switch (e.key) {
        case "ArrowDown":
          to = Math.min(last, index + cols);
          break;
        case "ArrowUp":
          to = Math.max(0, index - cols);
          break;
        case "ArrowRight":
          if (layout === "grid") to = Math.min(last, index + 1);
          break;
        case "ArrowLeft":
          if (layout === "grid") to = Math.max(0, index - 1);
          break;
        case "Home":
          to = 0;
          break;
        case "End":
          to = last;
          break;
      }
      if (to === undefined || e.altKey || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      move(to);
    },
    [count, layout, move],
  );

  const itemProps = (index: number) => ({
    ref: (el: HTMLElement | null) => {
      refs.current[index] = el;
    },
    tabIndex: index === current ? 0 : -1,
    onFocus: () => setActive(index),
    onKeyDown: (e: KeyboardEvent) => onKeyDown(e, index),
  });

  return { itemProps, focusFirst: () => move(0) };
}
