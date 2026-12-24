import { extensionOf } from "./naming.js";

/**
 * Which files may open in the browser (R22), and with what content type. Only types that can't run
 * script: no HTML, SVG, XML or anything unknown, which always download (docs/security.md: "Files and links").
 * The content type comes from this list, not from what the uploading browser claimed.
 */
const INLINE: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  flac: "audio/flac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  // Text is read by the app (fetch) and shown as text or rendered markdown, never as a page.
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  markdown: "text/plain; charset=utf-8",
  csv: "text/plain; charset=utf-8",
  log: "text/plain; charset=utf-8",
  json: "text/plain; charset=utf-8",
};

/** Types a browser could render as a page or run, even from an attachment: never sent as themselves. */
const RUNNABLE = /^(text\/(html|xml|javascript|ecmascript)|application\/(xml|xhtml\+xml|javascript|ecmascript)|[a-z]+\/[a-z0-9.+-]*\+xml)$/i;

export interface Delivery {
  inline: boolean;
  contentType: string;
  contentDisposition: string;
}

/** "Résumé "final".pdf" → `filename="Resume final.pdf"; filename*=UTF-8''R%C3%A9sum%C3%A9%20%22final%22.pdf` (RFC 6266). */
export function filenameParams(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "")
    .trim() || "download";
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * How S3 should send a file: inline (for a preview) only when asked and the type is on the safe
 * list; otherwise as an attachment with its name, in its stored type (or octet-stream).
 */
export function deliveryFor(name: string, storedType: string | undefined, wantInline: boolean): Delivery {
  const safe = INLINE[extensionOf(name)];
  if (wantInline && safe) return { inline: true, contentType: safe, contentDisposition: `inline; ${filenameParams(name)}` };
  const type = storedType && !RUNNABLE.test(storedType) ? storedType : "application/octet-stream";
  return { inline: false, contentType: type, contentDisposition: `attachment; ${filenameParams(name)}` };
}
