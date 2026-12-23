import type { ObjectId } from "mongodb";
import type { DrivesRepository } from "../drives/repository.js";
import type { FileStore } from "../files/store.js";
import type { ProcessingQueue } from "../processor/queue.js";
import type { ItemsRepository, ItemDoc } from "../items/repository.js";
import type { LinksRepository } from "../links/repository.js";
import type { SharesRepository } from "../shares/repository.js";

/** Trash older than this is purged by the janitor (R26); deleted drives wait as long. */
export const TRASH_DAYS = 30;
export const PURGE_BATCH = 500;

export interface PurgeDeps {
  /** For the janitor's requeue sweep. */
  queue?: ProcessingQueue;
  items: ItemsRepository;
  drives: DrivesRepository;
  shares: SharesRepository;
  links: LinksRepository;
  files?: FileStore;
}

/** When something trashed (or deleted) at `at` is purged. */
export const purgesAt = (at: Date) => new Date(at.getTime() + TRASH_DAYS * 24 * 60 * 60 * 1000);

/**
 * Deletes an item and everything in it for good (R26, R27), in batches of 500. In each batch the
 * stored bytes go first, then shares and links, then the documents, then the drive's byte count.
 * If this stops partway, what's left still has its documents (with the item last of all, so it
 * stays in the trash) and running it again finishes: a document never outlives a purge that
 * completed, and bytes are never deleted while a live document points at them.
 * Returns how many items were deleted.
 */
export async function purgeItem(deps: PurgeDeps, rootId: ObjectId): Promise<number> {
  let purged = 0;
  for (;;) {
    const batch = await deps.items.purgeBatch(rootId, PURGE_BATCH);
    if (!batch.length) return purged;
    await deleteBatch(deps, batch);
    purged += batch.length;
  }
}

/**
 * Deletes a deleted shared drive for good (R9): everything in it, in the same batches and order,
 * then its shares and links, then the drive itself. Returns how many items were deleted.
 */
export async function purgeDrive(deps: PurgeDeps, driveId: ObjectId): Promise<number> {
  let purged = 0;
  for (;;) {
    const batch = await deps.items.driveBatch(driveId, PURGE_BATCH);
    if (!batch.length) break;
    await deleteBatch(deps, batch);
    purged += batch.length;
  }
  await deps.shares.deleteForDrive(driveId);
  await deps.links.deleteForDrive(driveId);
  await deps.drives.deletePurged(driveId);
  return purged;
}

/**
 * Deletes up to 1000 items: stored bytes (and any unfinished multipart upload) first, then shares
 * and links, then the documents, then the drives' byte counts. If it fails partway, the documents
 * are still there to try again.
 */
export async function deleteBatch(deps: PurgeDeps, batch: ItemDoc[]): Promise<void> {
  const stored = batch.filter((i) => i.kind === "file" && i.s3Key);
  if (stored.length) {
    if (!deps.files) throw new Error("file storage not configured");
    for (const f of stored) if (f.upload) await deps.files.abortMultipart(f.s3Key!, f.upload.uploadId);
    // The file, and what the processor made from it (full text, thumbnails).
    const keys = stored.flatMap((f) => [f.s3Key!, ...(f.textKey ? [f.textKey] : []), ...(f.thumbs ? [f.thumbs.small, f.thumbs.large] : [])]);
    for (let i = 0; i < keys.length; i += 1000) await deps.files.deleteMany(keys.slice(i, i + 1000));
  }
  const ids = batch.map((i) => i._id);
  await deps.shares.deleteForItems(ids);
  await deps.links.deleteForItems(ids);
  await deps.items.deleteByIds(ids);
  for (const [driveId, bytes] of readyBytesByDrive(batch)) await deps.drives.addBytes(driveId, -bytes);
}

/** Bytes counted in drives.bytesUsed (finished uploads only), per drive. */
function readyBytesByDrive(batch: ItemDoc[]): Map<ObjectId, number> {
  const byKey = new Map<string, { id: ObjectId; bytes: number }>();
  for (const i of batch) {
    if (i.kind !== "file" || i.uploadStatus !== "ready" || !i.size) continue;
    const key = i.driveId.toHexString();
    const entry = byKey.get(key) ?? { id: i.driveId, bytes: 0 };
    entry.bytes += i.size;
    byKey.set(key, entry);
  }
  return new Map([...byKey.values()].map((e) => [e.id, e.bytes]));
}
