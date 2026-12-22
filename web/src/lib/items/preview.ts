/** How a file previews in the browser (R22). Mirrors the API's inline list (api/src/files/disposition.ts). */
export type PreviewKind = "image" | "pdf" | "video" | "audio" | "text" | "markdown";

const BY_EXT: Record<string, PreviewKind> = {
  jpg: "image", jpeg: "image", png: "image", gif: "image", webp: "image", avif: "image", bmp: "image", heic: "image", heif: "image",
  pdf: "pdf",
  mp4: "video", m4v: "video", mov: "video", webm: "video",
  mp3: "audio", m4a: "audio", aac: "audio", wav: "audio", flac: "audio", ogg: "audio", oga: "audio",
  txt: "text", csv: "text", log: "text", json: "text",
  md: "markdown", markdown: "markdown",
};

/** Text previews read the whole file, so only up to 1 MB. */
export const TEXT_PREVIEW_MAX = 1024 * 1024;

export function previewKind(item: { kind: string; ext?: string | null; size?: number | null }): PreviewKind | null {
  if (item.kind !== "FILE") return null;
  const kind = BY_EXT[(item.ext ?? "").toLowerCase()];
  if (!kind) return null;
  if ((kind === "text" || kind === "markdown") && (item.size ?? 0) > TEXT_PREVIEW_MAX) return null;
  return kind;
}
