/** How a file previews in the browser (R22). Mirrors the API's inline list (api/src/files/disposition.ts). */
export type PreviewKind = "image" | "pdf" | "video" | "audio" | "text" | "markdown" | "word";

const BY_EXT: Record<string, PreviewKind> = {
  jpg: "image", jpeg: "image", png: "image", gif: "image", webp: "image", avif: "image", bmp: "image", heic: "image", heif: "image",
  pdf: "pdf",
  mp4: "video", m4v: "video", mov: "video", webm: "video",
  mp3: "audio", m4a: "audio", aac: "audio", wav: "audio", flac: "audio", ogg: "audio", oga: "audio",
  txt: "text", csv: "text", log: "text", json: "text",
  md: "markdown", markdown: "markdown",
  doc: "word", docx: "word",
};

/** Text previews read the whole file, so only up to 1 MB. */
export const TEXT_PREVIEW_MAX = 1024 * 1024;
/** Word files are read and drawn in the browser, so only up to 20 MB (R60). */
export const WORD_PREVIEW_MAX = 20 * 1024 * 1024;

const MAX_SIZE: Partial<Record<PreviewKind, number>> = { text: TEXT_PREVIEW_MAX, markdown: TEXT_PREVIEW_MAX, word: WORD_PREVIEW_MAX };

type Previewable = { kind: string; ext?: string | null; size?: number | null };

const kindOf = (item: Previewable) => (item.kind === "FILE" ? BY_EXT[(item.ext ?? "").toLowerCase()] : undefined);

/** A type that does preview, in a file too big for it. */
export function tooBigToPreview(item: Previewable): boolean {
  const kind = kindOf(item);
  return !!kind && (item.size ?? 0) > (MAX_SIZE[kind] ?? Infinity);
}

export function previewKind(item: Previewable): PreviewKind | null {
  return tooBigToPreview(item) ? null : (kindOf(item) ?? null);
}
