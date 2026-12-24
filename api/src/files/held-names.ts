import type { MercuriusContext } from "mercurius";
import type { ObjectId } from "mongodb";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import type { ItemDoc } from "../items/repository.js";

/**
 * An unfinished upload holds its file's name (so two uploads can't race for it). One with no sign
 * of life for this long was abandoned (a closed tab, a lost connection) and gives the name up.
 * Browsers ask for part links every few seconds while sending, so an hour is generous.
 */
export const UPLOAD_IDLE_MS = 60 * 60 * 1000;

const lastActive = (i: ItemDoc) => (i.uploadActiveAt ?? i.createdAt).getTime();

/** Throws away an upload that won't complete: its bytes in storage and its item. */
export async function discardUpload(ctx: MercuriusContext, item: ItemDoc): Promise<void> {
  if (!ctx.files) throw new Error("file storage not configured");
  if (item.upload) await ctx.files.abortMultipart(item.s3Key!, item.upload.uploadId);
  await ctx.files.delete(item.s3Key!);
  await repos(ctx).items.deleteUploading(item._id);
}

/**
 * Before a name in a folder goes to something else (a rename, a move, a new folder or upload):
 * discards abandoned uploads holding any of the names. Returns the names still held by uploads in
 * progress.
 */
export async function releaseAbandonedUploads(
  ctx: MercuriusContext,
  driveId: ObjectId,
  parentId: ObjectId | null,
  names: string[],
  now = Date.now(),
): Promise<string[]> {
  const held: string[] = [];
  for (const upload of await repos(ctx).items.uploadsNamed(driveId, parentId, names)) {
    if (now - lastActive(upload) > UPLOAD_IDLE_MS) await discardUpload(ctx, upload);
    else held.push(upload.name);
  }
  return held;
}

/** The answer when a name is held by an upload that's still going. */
export const heldByUpload = (names: string[]) =>
  gqlError(
    "CONFLICT",
    names.length === 1
      ? `"${names[0]}" is being uploaded right now. Try again when the upload finishes, or use another name.`
      : `These names are being uploaded right now: ${names.map((n) => `"${n}"`).join(", ")}. Try again when the uploads finish.`,
    { reason: "NAME_HELD_BY_UPLOAD" },
  );
