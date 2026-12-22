/** The drag payload for moving items within the app (never "Files", so the upload overlay ignores it). */
export const ITEM_DRAG_TYPE = "application/x-clang-drive-item";

const CATEGORY: Record<string, string> = {
  image: "Image",
  pdf: "PDF",
  document: "Document",
  text: "Text",
  spreadsheet: "Spreadsheet",
  presentation: "Presentation",
  video: "Video",
  audio: "Audio",
  archive: "Archive",
  other: "File",
};

/** "Folder", "PDF", "Image (JPG)", "Document (DOCX)". */
export function typeLabel(item: { kind: string; category?: string | null; ext?: string | null }): string {
  if (item.kind === "FOLDER") return "Folder";
  const base = CATEGORY[item.category ?? "other"] ?? "File";
  const ext = item.ext?.toUpperCase();
  return ext && ext !== base ? `${base} (${ext})` : base;
}

/** The part of a name to select when renaming: a file's name without its extension. */
export function nameSelection(name: string, kind: string): [number, number] {
  if (kind === "FOLDER") return [0, name.length];
  const dot = name.lastIndexOf(".");
  return [0, dot > 0 ? dot : name.length];
}

/** A full date and time for details: "Mar 4, 2019, 3:42 PM". */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}
