import { ObjectId } from "mongodb";
import type { FileStore } from "../files/store.js";
import type { ItemDoc, ItemsRepository, ProcessingStatus } from "../items/repository.js";
import { officeText, pdfText, routeFor, TEXT_READ_BYTES, textFrom, truncateUtf8, type Route } from "./extract.js";
import { makeThumbnails } from "./thumbnails.js";

/** SQS delivers a message this many times before it goes to the dead-letter queue. */
export const MAX_ATTEMPTS = 3;

/** Derived objects live under derived/, which stays in S3 Standard (see the bucket's lifecycle rules). */
export const textKeyFor = (id: ObjectId | string) => `derived/text/${String(id)}.txt`;
export const thumbKeysFor = (id: ObjectId | string) => ({
  small: `derived/thumbs/${String(id)}-small.webp`,
  large: `derived/thumbs/${String(id)}-large.webp`,
});

export interface ProcessorDeps {
  items: ItemsRepository;
  files: FileStore;
}

/** The file itself can't be read (damaged, or not what its name says): retrying won't help. */
export class UnreadableFileError extends Error {}

export type Outcome = ProcessingStatus | "ignored";

/**
 * Processes one file (R47): plain text, PDF text layers and Office text for search, thumbnails for
 * images. Idempotent: it claims the file first, so a duplicate message, or one for a file that's
 * already done, does nothing ("ignored"). A transient failure puts the file back to pending and
 * throws, so SQS redelivers it; on the last delivery, or when the file can't be read, it's marked
 * failed with a reason (R51).
 */
export async function processItem(deps: ProcessorDeps, itemId: string, opts: { receiveCount?: number } = {}): Promise<Outcome> {
  if (!ObjectId.isValid(itemId)) return "ignored";
  const item = await deps.items.startProcessing(new ObjectId(itemId));
  if (!item) return "ignored";

  const route = routeFor(item);
  if (route.kind === "skip") {
    await deps.items.finishProcessing(item._id, { status: "skipped", error: route.reason });
    return "skipped";
  }
  try {
    const result = await run(deps, item, route);
    await deps.items.finishProcessing(item._id, { status: "done", ...result });
    return "done";
  } catch (err) {
    const unreadable = err instanceof UnreadableFileError;
    if (unreadable || (opts.receiveCount ?? 1) >= MAX_ATTEMPTS) {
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

async function run(deps: ProcessorDeps, item: ItemDoc, route: Exclude<Route, { kind: "skip" }>) {
  const key = item.s3Key!;
  if (route.kind === "image") {
    const bytes = await deps.files.getBytes(key);
    const thumbs = await readable("This image couldn't be read. It may be damaged.", () => makeThumbnails(bytes));
    const keys = thumbKeysFor(item._id);
    await deps.files.put(keys.small, thumbs.small, "image/webp");
    await deps.files.put(keys.large, thumbs.large, "image/webp");
    return { thumbs: keys };
  }

  let text: string;
  if (route.kind === "text") {
    text = textFrom(await deps.files.getBytes(key, TEXT_READ_BYTES));
  } else if (route.kind === "pdf") {
    const bytes = await deps.files.getBytes(key);
    text = (await readable("This PDF couldn't be read. It may be damaged or password-protected.", () => pdfText(bytes))).text;
  } else {
    const bytes = await deps.files.getBytes(key);
    text = await readable("This document couldn't be read. It may be damaged.", async () => officeText(bytes, route.format));
  }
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
