import { ObjectId } from "mongodb";
import type { FileStore } from "../files/store.js";
import type { AiStatus, ItemDoc, ItemsRepository, ProcessingStatus } from "../items/repository.js";
import { AiUnusableError, isTransientAiError, MAX_CALLS_PER_FILE, MAX_OCR_PAGES, PDF_CHUNK_PAGES, type AiClient, type AiInput, type AiResult } from "./ai.js";
import { redactText } from "./redact.js";
import { officeText, pdfText, routeFor, TEXT_READ_BYTES, textFrom, truncateUtf8, type Route } from "./extract.js";
import { pdfChunks } from "./pdf-chunks.js";
import { imageForClaude, makeThumbnails } from "./thumbnails.js";

/** SQS delivers a message this many times before it goes to the dead-letter queue. */
export const MAX_ATTEMPTS = 3;
/** A PDF with less text than this per page, on average, is treated as scanned and OCR'd (R48). */
export const SCANNED_CHARS_PER_PAGE = 100;

/** Derived objects live under derived/, which stays in S3 Standard (see the bucket's lifecycle rules). */
export const textKeyFor = (id: ObjectId | string) => `derived/text/${String(id)}.txt`;
export const thumbKeysFor = (id: ObjectId | string) => ({
  small: `derived/thumbs/${String(id)}-small.webp`,
  large: `derived/thumbs/${String(id)}-large.webp`,
});

export interface ProcessorDeps {
  items: ItemsRepository;
  files: FileStore;
  /** Undefined when the AI step is switched off (N6). */
  ai?: AiClient;
  /** The monthly call cap; required with `ai`. */
  budget?: { reserve(): Promise<boolean> };
  log?: (obj: Record<string, unknown>) => void;
}

/** The file itself can't be read (damaged, or not what its name says): retrying won't help. */
export class UnreadableFileError extends Error {}

export type Outcome = ProcessingStatus | "ignored";

/**
 * Processes one file: text for search from plain text, PDF text layers and Office files (R47);
 * thumbnails for images; and, when switched on, Claude's description and tags for both, with OCR
 * of images and scanned PDFs (R48, R49). Idempotent: it claims the file first, so a duplicate
 * message, or one for a file that's already done, does nothing ("ignored"). A passing failure puts
 * the file back to pending and throws, so SQS redelivers it; on the last delivery, or when the file
 * can't be read, it's marked failed with a reason (R51). A Claude failure on the last delivery
 * doesn't fail the file: it's done without AI.
 */
export async function processItem(deps: ProcessorDeps, itemId: string, opts: { receiveCount?: number } = {}): Promise<Outcome> {
  if (!ObjectId.isValid(itemId)) return "ignored";
  const item = await deps.items.startProcessing(new ObjectId(itemId));
  if (!item) return "ignored";

  const route = routeFor(item);
  if (route.kind === "skip") {
    await deps.items.finishProcessing(item._id, { status: "skipped", error: route.reason, ai: "none" });
    return "skipped";
  }
  const lastAttempt = (opts.receiveCount ?? 1) >= MAX_ATTEMPTS;
  try {
    // "Don't read contents" (R56): images still get thumbnails (made here, no AI); nothing is read.
    if (item.contentsPrivate) {
      const thumbs = route.kind === "image" ? await thumbnails(deps, item) : undefined;
      await deps.items.finishProcessing(item._id, { status: "done", ...(thumbs ? { thumbs } : {}), ai: "private" });
      return "done";
    }
    const ai = new AiSession(deps, item.name, lastAttempt);
    const { text, thumbs } = await run(deps, item, route, ai);
    // The setting may have been turned on while this ran: then keep nothing that was read.
    if ((await deps.items.findById(item._id))?.contentsPrivate) {
      await deps.items.finishProcessing(item._id, { status: "done", ...(thumbs ? { thumbs } : {}), ai: "private" });
      return "done";
    }
    if (ai.meta) await deps.items.applyAiMetadata(item._id, ai.meta);
    await deps.items.finishProcessing(item._id, { status: "done", ...(thumbs ? { thumbs } : {}), ...(await saveText(deps, item, text)), ai: ai.status });
    return "done";
  } catch (err) {
    const unreadable = err instanceof UnreadableFileError;
    if (unreadable || lastAttempt) {
      await deps.items.finishProcessing(item._id, {
        status: "failed",
        error: unreadable ? err.message : "Processing kept failing. Try again later.",
      });
      return "failed";
    }
    await deps.items.finishProcessing(item._id, { status: "pending" });
    throw err;
  }
}

/**
 * One file's Claude calls: at most MAX_CALLS_PER_FILE, each reserved against the monthly cap. Keeps
 * the first description and tags it gets, and what happened (the file's processing.ai).
 */
class AiSession {
  status: AiStatus = "none";
  meta?: { description?: string; tags?: string[] };
  private calls = 0;
  private stopped = false;

  constructor(
    private readonly deps: ProcessorDeps,
    readonly name: string,
    private readonly lastAttempt: boolean,
  ) {
    if (!deps.ai || !deps.budget) {
      this.status = "off";
      this.stopped = true;
    }
  }

  /** Whether another call could be made (so callers can skip preparing input for nothing). */
  get available() {
    return !this.stopped && this.calls < MAX_CALLS_PER_FILE;
  }

  async call(input: AiInput): Promise<AiResult | undefined> {
    if (!this.available) return undefined;
    if (this.calls === 0 && this.deps.ai!.ready && !(await this.deps.ai!.ready())) {
      this.status = "off";
      this.stopped = true;
      return undefined;
    }
    if (!(await this.deps.budget!.reserve())) {
      this.status = "limit";
      this.stopped = true;
      return undefined;
    }
    this.calls++;
    try {
      const result = await this.deps.ai!.describe(input);
      if (this.status !== "failed") this.status = "done";
      if (!this.meta && (result.description || result.tags.length)) {
        this.meta = { description: result.description ? await redactText(result.description) : undefined, tags: await Promise.all(result.tags.map(redactText)) };
      }
      return { ...result, text: result.text ? await redactText(result.text) : result.text };
    } catch (err) {
      // Rate limits, overload and network errors retry the whole file later, unless this is its last try.
      if (isTransientAiError(err) && !this.lastAttempt) throw err;
      this.deps.log?.({ msg: "ai step failed", name: this.name, error: err instanceof Error ? err.message : String(err), unusable: err instanceof AiUnusableError });
      this.status = "failed";
      this.stopped = true;
      return undefined;
    }
  }
}

/** Makes and stores an image's thumbnails. */
async function thumbnails(deps: ProcessorDeps, item: ItemDoc, bytes?: Uint8Array) {
  const data = bytes ?? (await deps.files.getBytes(item.s3Key!));
  const thumbs = await readable("This image couldn't be read. It may be damaged.", () => makeThumbnails(data));
  const keys = thumbKeysFor(item._id);
  await deps.files.put(keys.small, thumbs.small, "image/webp");
  await deps.files.put(keys.large, thumbs.large, "image/webp");
  return keys;
}

/** Reads a file: its text (masked, R57) and, for images, thumbnails. Stores only the thumbnails. */
async function run(deps: ProcessorDeps, item: ItemDoc, route: Exclude<Route, { kind: "skip" }>, ai: AiSession): Promise<{ text: string; thumbs?: { small: string; large: string } }> {
  const key = item.s3Key!;
  if (route.kind === "image") {
    const bytes = await deps.files.getBytes(key);
    const thumbs = await thumbnails(deps, item, bytes);
    let ocr = "";
    if (ai.available) ocr = (await ai.call({ kind: "image", name: item.name, jpeg: await imageForClaude(bytes) }))?.text ?? "";
    return { thumbs, text: ocr };
  }

  let text: string;
  if (route.kind === "text") {
    text = textFrom(await deps.files.getBytes(key, TEXT_READ_BYTES));
  } else if (route.kind === "pdf") {
    const bytes = await deps.files.getBytes(key);
    const layer = await readable("This PDF couldn't be read. It may be damaged or password-protected.", () => pdfText(bytes));
    text = await redactText(layer.text);
    if (layer.pages > 0 && text.length / layer.pages < SCANNED_CHARS_PER_PAGE && ai.available) {
      const ocr = await ocrPdf(bytes, item.name, ai);
      if (ocr) text = [text, ocr].filter(Boolean).join("\n\n");
      return { text };
    }
  } else {
    const bytes = await deps.files.getBytes(key);
    text = await readable("This document couldn't be read. It may be damaged.", async () => officeText(bytes, route.format));
  }
  // Masked before it's stored or sent (R57).
  text = await redactText(text);
  if (text && ai.available) await ai.call({ kind: "text", name: item.name, text });
  return { text };
}

/** A scanned PDF's text, read by Claude in runs of up to 20 pages, at most 200 pages (R48). */
async function ocrPdf(bytes: Uint8Array, name: string, ai: AiSession): Promise<string> {
  let chunks;
  try {
    ({ chunks } = await pdfChunks(bytes, PDF_CHUNK_PAGES, MAX_OCR_PAGES));
  } catch {
    // pdf.js read it but pdf-lib can't split it: keep what the text layer had.
    return "";
  }
  const texts: string[] = [];
  for (const chunk of chunks) {
    if (!ai.available) break;
    const result = await ai.call({ kind: "pdf", name, ...chunk });
    if (result?.text) texts.push(result.text);
  }
  return texts.join("\n\n");
}

/** Stores the full text in S3 and the first 100 KB on the item, for search. */
async function saveText(deps: ProcessorDeps, item: ItemDoc, text: string) {
  if (!text) return { extractedText: "" };
  const textKey = textKeyFor(item._id);
  await deps.files.put(textKey, text, "text/plain; charset=utf-8");
  return { extractedText: truncateUtf8(text), textKey };
}

/** Runs a parser, turning its failure into UnreadableFileError (not worth retrying). */
async function readable<T>(message: string, parse: () => Promise<T>): Promise<T> {
  try {
    return await parse();
  } catch (err) {
    throw new UnreadableFileError(message, { cause: err });
  }
}
