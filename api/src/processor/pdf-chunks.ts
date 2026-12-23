import { PDFDocument } from "pdf-lib";

/** Biggest PDF sent in one request (the API takes 32 MB per request; base64 adds a third). */
export const MAX_CHUNK_BYTES = 20 * 1024 ** 2;

export interface PdfChunk {
  pdf: Uint8Array;
  firstPage: number;
  pages: number;
}

/**
 * Splits a PDF into runs of at most `perChunk` pages, covering at most `maxPages` from the start.
 * A run too big to send is split in half, down to single pages; a single page that's still too big
 * is left out.
 */
export async function pdfChunks(bytes: Uint8Array, perChunk: number, maxPages: number): Promise<{ chunks: PdfChunk[]; totalPages: number }> {
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const totalPages = source.getPageCount();
  const chunks: PdfChunk[] = [];

  async function add(first: number, count: number): Promise<void> {
    const out = await PDFDocument.create({ updateMetadata: false });
    const pages = await out.copyPages(source, Array.from({ length: count }, (_, i) => first + i));
    for (const p of pages) out.addPage(p);
    const pdf = await out.save();
    if (pdf.length <= MAX_CHUNK_BYTES) {
      chunks.push({ pdf, firstPage: first + 1, pages: count });
    } else if (count > 1) {
      const half = Math.ceil(count / 2);
      await add(first, half);
      await add(first + half, count - half);
    }
  }

  const covered = Math.min(totalPages, maxPages);
  for (let first = 0; first < covered; first += perChunk) await add(first, Math.min(perChunk, covered - first));
  return { chunks, totalPages };
}
