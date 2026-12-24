"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { folderKey } from "@/lib/hooks/folder";
import { graphqlUploadApi } from "@/lib/upload/api";
import { isActive, UploadManager, type Destination } from "@/lib/upload/manager";
import { xhrTransport } from "@/lib/upload/xhr";
import { BottomDock } from "@/components/shell/bottom-dock";
import { UploadTray } from "./upload-tray";

const UploadContext = createContext<UploadManager | null>(null);

/** The tab's upload queue, the tray that shows it, and page-wide guards for dragged files. */
export function UploadProvider({ children, manager: given }: { children: ReactNode; manager?: UploadManager }) {
  const client = useQueryClient();
  const [manager] = useState(() => {
    if (given) return given;
    // A batch of small files finishes in quick succession: refresh at most every 0.8 s. The whole
    // drive's listings, since a folder upload adds to folders under the destination too.
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const refresh = (d: Destination) => {
      const key = folderKey(d.driveId, undefined).slice(0, 2);
      const id = key.join("/");
      if (timers.has(id)) return;
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          void client.invalidateQueries({ queryKey: key });
          void client.invalidateQueries({ queryKey: ["recent"] });
          void client.invalidateQueries({ queryKey: ["storage"] });
        }, 800),
      );
    };
    return new UploadManager({ api: graphqlUploadApi, transport: xhrTransport }, refresh);
  });
  const entries = useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot);
  const busy = entries.some(isActive);

  // Closing the tab would stop uploads in progress: ask first.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  // A file dropped anywhere outside a drop target must not make the browser open it instead.
  useEffect(() => {
    const guard = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", guard);
    window.addEventListener("drop", guard);
    return () => {
      window.removeEventListener("dragover", guard);
      window.removeEventListener("drop", guard);
    };
  }, []);

  return (
    <UploadContext.Provider value={manager}>
      {children}
      <BottomDock tray={<UploadTray manager={manager} entries={entries} />} />
    </UploadContext.Provider>
  );
}

export function useUploads(): UploadManager {
  const m = useContext(UploadContext);
  if (!m) throw new Error("useUploads needs an UploadProvider");
  return m;
}
