"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { ToastStore } from "@/lib/toast/store";

const ToastContext = createContext<ToastStore | null>(null);

/** The app's toasts. They're drawn by <ToastStack>, which the bottom dock places above uploads. */
export function ToastProvider({ children, store: given }: { children: ReactNode; store?: ToastStore }) {
  const [store] = useState(() => given ?? new ToastStore());
  return <ToastContext.Provider value={store}>{children}</ToastContext.Provider>;
}

export function useToasts(): ToastStore {
  const store = useContext(ToastContext);
  if (!store) throw new Error("useToasts needs a ToastProvider");
  return store;
}

/** For the dock: no provider (some tests) means no toasts. */
export const useOptionalToasts = () => useContext(ToastContext);
