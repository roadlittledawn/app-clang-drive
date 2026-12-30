"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { mountWord } from "@/lib/items/word";

/**
 * The page a Word file is drawn into. The frame's sandbox leaves out scripts, and this policy stops
 * everything else from loading: the only images allowed are the ones inside the file (N10).
 */
const FRAME = `<!doctype html><html lang=""><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; font-src data: blob:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root{color-scheme:light}body{margin:0;background:#fff;color:#111}</style></head><body><main></main></body></html>`;

/** A Word file, read and drawn in the browser (R58). The app draws into the frame; nothing in it can run. */
export function WordPreview({ url, name, onFail, onClose }: { url: string; name: string; onFail: () => void; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameReady, setFrameReady] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const fail = useEffectEvent(onFail);
  const close = useEffectEvent(onClose);

  useEffect(() => {
    const el = frame.current;
    const doc = el?.contentDocument;
    const main = doc?.querySelector("main");
    if (!frameReady || !el || !doc || !main) return;
    const stop = new AbortController();

    // Keys pressed inside a frame don't reach the page around it: hand them to the preview.
    // Not in Safari, which runs no listeners in a frame without scripts. Allowing scripts would undo the isolation.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close();
      const { key, altKey, ctrlKey, metaKey, shiftKey } = e;
      el.dispatchEvent(new KeyboardEvent("keydown", { key, altKey, ctrlKey, metaKey, shiftKey, bubbles: true }));
    };
    doc.addEventListener("keydown", onKeyDown);

    void (async () => {
      try {
        const res = await fetch(url, { signal: stop.signal });
        if (!res.ok) throw new Error(String(res.status));
        const bytes = await res.arrayBuffer();
        if (stop.signal.aborted) return;
        await mountWord(main, bytes);
        if (!stop.signal.aborted) setDrawn(true);
      } catch {
        if (!stop.signal.aborted) fail();
      }
    })();
    return () => {
      stop.abort();
      doc.removeEventListener("keydown", onKeyDown);
    };
  }, [url, frameReady]);

  return (
    <div className="relative h-full w-full max-w-4xl">
      {/* Covered while it loads, never hidden: Safari can ignore the scroll wheel over a frame that was hidden at first. */}
      <iframe ref={frame} title={name} sandbox="allow-same-origin" srcDoc={FRAME} onLoad={() => setFrameReady(true)} className="h-full w-full rounded-sm bg-white" />
      {!drawn && <p className="absolute inset-0 grid place-items-center rounded-sm bg-white text-[oklch(45%_0.01_70)]">Loading…</p>}
    </div>
  );
}
