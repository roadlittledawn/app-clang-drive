export type Category =
  | "image"
  | "pdf"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "text"
  | "video"
  | "audio"
  | "archive"
  | "other";

/** "Scan.PDF" → "pdf"; no extension (or a dotfile like ".env") → "". */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

const BY_EXT: Record<string, Category> = {
  pdf: "pdf",
  doc: "document", docx: "document", odt: "document", rtf: "document", pages: "document",
  xls: "spreadsheet", xlsx: "spreadsheet", ods: "spreadsheet", csv: "spreadsheet", tsv: "spreadsheet", numbers: "spreadsheet",
  ppt: "presentation", pptx: "presentation", odp: "presentation", key: "presentation",
  txt: "text", md: "text", json: "text", xml: "text", yaml: "text", yml: "text", log: "text",
  zip: "archive", tar: "archive", gz: "archive", tgz: "archive", "7z": "archive", rar: "archive", bz2: "archive",
  jpg: "image", jpeg: "image", png: "image", gif: "image", webp: "image", tif: "image", tiff: "image", bmp: "image",
  svg: "image", heic: "image", heif: "image", raw: "image", dng: "image", cr2: "image", nef: "image",
  mp4: "video", m4v: "video", mov: "video", avi: "video", mkv: "video", webm: "video", mpg: "video", mpeg: "video", "3gp": "video",
  mp3: "audio", m4a: "audio", wav: "audio", flac: "audio", aac: "audio", ogg: "audio", oga: "audio", aiff: "audio",
};

/** The browse/search category, from the extension first (office types often arrive as octet-stream). */
export function categoryOf(name: string, mimeType: string): Category {
  const byExt = BY_EXT[extensionOf(name)];
  if (byExt) return byExt;
  if (mimeType === "application/pdf") return "pdf";
  const top = mimeType.split("/")[0];
  if (top === "image" || top === "video" || top === "audio") return top;
  if (top === "text") return "text";
  return "other";
}

const MIME = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

/** The browser's MIME type if it looks valid (parameters dropped), else application/octet-stream. */
export function cleanMimeType(raw: string | null | undefined): string {
  const base = (raw ?? "").split(";")[0]!.trim().toLowerCase();
  return MIME.test(base) ? base : "application/octet-stream";
}

/** "photo.jpg", 2 → "photo (2).jpg"; "notes", 1 → "notes (1)"; ".env", 1 → ".env (1)". */
export function withCopyNumber(name: string, n: number): string {
  const ext = extensionOf(name);
  if (!ext) return `${name} (${n})`;
  return `${name.slice(0, -(ext.length + 1))} (${n}).${name.slice(-ext.length)}`;
}
