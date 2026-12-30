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
<style>
:root{color-scheme:light}
body{margin:0;background:#fff;color:#111}
/* docx-preview draws pages on a gray desk. Here they're one white sheet, as for .doc files. */
.docx-wrapper{background:none!important;padding:0!important}
.docx-wrapper>section.docx{box-shadow:none!important;margin:0 auto!important}
.docx-wrapper>section.docx+section.docx{border-top:1px dashed #cbd5e1}
/* A file that doesn't say its page size or margins. */
section.docx:not([style*="width"]){width:100%}
section.docx:not([style*="padding"]){padding:24px!important}
img{max-width:100%!important}
/* Phones: the text wraps to the screen instead of the paper, and a wide table scrolls by itself (N8). */
@media (max-width:700px){
  .msdoc-root{padding:16px!important}
  .docx-wrapper{display:block!important}
  .docx-wrapper>section.docx{width:auto!important;min-height:0!important;padding:20px 16px!important;overflow-wrap:anywhere}
  .docx-wrapper table{display:block;max-width:100%;overflow-x:auto;overflow-wrap:normal}
}
</style></head><body><main></main></body></html>`;

/** A Word file, read and drawn in the browser (R58). The app draws into the frame; nothing in it can run. */
export function WordPreview({ url, name, onFail, onClose }: { url: string; name: string; onFail: () => void; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  // Counted, not a flag: an empty frame can report a load before its page does.
  const [loads, setLoads] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const fail = useEffectEvent(onFail);
  const close = useEffectEvent(onClose);

  useEffect(() => {
    const el = frame.current;
    const doc = el?.contentDocument;
    const main = doc?.querySelector("main");
    if (!loads || !el || !doc || !main) return;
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
  }, [url, loads]);

  return (
    <div className="relative h-full w-full max-w-4xl">
      {/* Covered while it loads, never hidden: Safari can ignore the scroll wheel over a frame that was hidden at first. */}
      <iframe ref={frame} title={name} sandbox="allow-same-origin" srcDoc={FRAME} onLoad={() => setLoads((n) => n + 1)} className="h-full w-full rounded-sm bg-white" />
      {!drawn && <p className="absolute inset-0 grid place-items-center rounded-sm bg-white text-[oklch(45%_0.01_70)]">Loading…</p>}
    </div>
  );
}
