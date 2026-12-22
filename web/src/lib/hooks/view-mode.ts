"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Layout } from "@/components/files/item-list";

const KEY = "clang-drive:view";
const listeners = new Set<() => void>();

function read(): Layout {
  try {
    return localStorage.getItem(KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

/** List or grid, remembered per browser. The server render always assumes list. */
export function useViewMode(): [Layout, (layout: Layout) => void] {
  const layout = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => "list" as const,
  );
  const set = useCallback((next: Layout) => {
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Private mode: the choice lasts for this page only.
    }
    listeners.forEach((cb) => cb());
  }, []);
  return [layout, set];
}
