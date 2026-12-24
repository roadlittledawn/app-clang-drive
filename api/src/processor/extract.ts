import { strFromU8, unzipSync } from "fflate";

/** What the processor does with a file, by its category and type (docs/architecture.md: "A processing run"). */
export type Route = { kind: "text" } | { kind: "pdf" } | { kind: "office"; format: OfficeFormat } | { kind: "image" } | { kind: "skip"; reason: string };
export type OfficeFormat = "docx" | "pptx" | "xlsx" | "odf";

/** Files bigger than this aren't read: video-sized, and too big to hold in memory to parse. */
export const MAX_PROCESS_BYTES = 2 * 1024 ** 3;
/** Documents (PDF, Office) are parsed in memory, so they have a lower cap. */
export const MAX_DOCUMENT_BYTES = 300 * 1024 ** 2;
/** Images bigger than this aren't decoded for thumbnails. */
export const MAX_IMAGE_BYTES = 200 * 1024 ** 2;
/** Plain text: only the start is read. */
export const TEXT_READ_BYTES = 2 * 1024 ** 2;
/** What's stored on the item for search; the full text goes to S3. */
export const MAX_EXTRACTED_BYTES = 100 * 1024;

const OFFICE: Record<string, OfficeFormat> = { docx: "docx", pptx: "pptx", xlsx: "xlsx", odt: "odf", ods: "odf", odp: "odf" };
const TEXT_EXT = new Set(["txt", "md", "markdown", "csv", "tsv", "json", "xml", "yaml", "yml", "log", "html", "htm", "rtf"]);
/** Images sharp can decode in Lambda (no HEIC: its prebuilt binaries leave out the HEVC decoder). */
const IMAGE_EXT = new Set(["jpg", "jpeg", "png", "gif", "webp", "tif", "tiff", "avif", "bmp", "svg"]);

export function routeFor(item: { ext?: string; category?: string; mimeType?: string; size?: number }): Route {
  const ext = item.ext ?? "";
  const size = item.size ?? 0;
  if (size > MAX_PROCESS_BYTES) return { kind: "skip", reason: "Files over 2 GB aren't processed." };
  if (OFFICE[ext]) return size > MAX_DOCUMENT_BYTES ? { kind: "skip", reason: "Documents over 300 MB aren't read." } : { kind: "office", format: OFFICE[ext] };
  if (ext === "pdf" || item.mimeType === "application/pdf") {
    return size > MAX_DOCUMENT_BYTES ? { kind: "skip", reason: "PDFs over 300 MB aren't read." } : { kind: "pdf" };
  }
  if (TEXT_EXT.has(ext) || item.mimeType?.startsWith("text/")) return { kind: "text" };
  if (IMAGE_EXT.has(ext)) return size > MAX_IMAGE_BYTES ? { kind: "skip", reason: "Images over 200 MB aren't read." } : { kind: "image" };
  if (item.category === "image") return { kind: "skip", reason: "This image type can't be read yet." };
  if (item.category === "video" || item.category === "audio") return { kind: "skip", reason: "Video and audio aren't processed yet." };
  return { kind: "skip", reason: "This file type isn't processed." };
}

/** Text from the start of a plain-text file. Invalid UTF-8 becomes replacement characters. */
export function textFrom(bytes: Uint8Array): string {
  return clean(new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^\uFEFF/, ""));
}

/** Collapses runs of spaces and blank lines, so stored text is mostly words. */
function clean(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A PDF's text layer, page by page. Scanned pages have none (AI OCR is task 29). */
export async function pdfText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    return { text: clean(text.join("\n\n")), pages: totalPages };
  } finally {
    await pdf.cleanup();
  }
}

/** The XML parts that hold an Office file's text, in reading order. */
function officeParts(format: OfficeFormat, names: string[]): string[] {
  const numbered = (re: RegExp) =>
    names.filter((n) => re.test(n)).sort((a, b) => Number(re.exec(a)![1]) - Number(re.exec(b)![1]));
  switch (format) {
    case "docx":
      return names.filter((n) => /^word\/(document|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(n)).sort((a, b) => Number(b.includes("document")) - Number(a.includes("document")));
    case "pptx":
      return [...numbered(/^ppt\/slides\/slide(\d+)\.xml$/), ...numbered(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/)];
    case "xlsx":
      return [...names.filter((n) => n === "xl/sharedStrings.xml"), ...numbered(/^xl\/worksheets\/sheet(\d+)\.xml$/)];
    case "odf":
      return names.filter((n) => n === "content.xml");
  }
}

/** Paragraph-ish elements: each ends a line. */
const BLOCK_END = /<\/(w:p|a:p|text:p|text:h|si|row)>|<(w:br|w:tab|text:line-break|text:tab)\b[^>]*\/>/g;
/** Elements whose content is text. Spreadsheets' inline strings and numbers are in <t> and <v>. */
const TEXT_RUN = /<(w:t|a:t|t|v|text:span)(?:\s[^>]*)?>([^<]*)<\/\1>/g;

/** Text from a .docx, .pptx, .xlsx or OpenDocument file: unzip, then read the text runs of its XML. */
export function officeText(bytes: Uint8Array, format: OfficeFormat): string {
  const files = unzipSync(bytes, { filter: (f) => f.name.endsWith(".xml") });
  const out: string[] = [];
  for (const name of officeParts(format, Object.keys(files))) {
    let xml = strFromU8(files[name]!);
    // OpenDocument puts text straight inside <text:p>, without run elements.
    if (format === "odf") xml = xml.replace(/<text:s(?:\s[^>]*)?\/>/g, " ").replace(/<(?!\/?text:(p|h)\b)[^>]+>/g, "");
    xml = xml.replace(BLOCK_END, (m) => `${m}\n`);
    if (format === "odf") {
      out.push(xml.replace(/<[^>]+>/g, ""));
      continue;
    }
    const lines = xml.split("\n").map((line) => [...line.matchAll(TEXT_RUN)].map((m) => m[2]).join(format === "xlsx" ? " " : ""));
    out.push(lines.filter((l) => l.trim()).join("\n"));
  }
  return clean(decodeEntities(out.join("\n")));
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e: string) => {
    const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    if (named[e.toLowerCase()]) return named[e.toLowerCase()]!;
    const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : m;
  });
}

/** Cuts text to at most `maxBytes` of UTF-8 without splitting a character. */
export function truncateUtf8(text: string, maxBytes = MAX_EXTRACTED_BYTES): string {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= maxBytes) return text;
  let end = maxBytes;
  while (end > 0 && (bytes[end]! & 0xc0) === 0x80) end--;
  return new TextDecoder().decode(bytes.subarray(0, end));
}
