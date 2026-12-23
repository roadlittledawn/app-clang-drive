import type { MercuriusContext } from "mercurius";
import { ObjectId } from "mongodb";
import { roleOn } from "../access/resolve.js";
import { can } from "../access/roles.js";
import type { DriveDoc } from "../drives/repository.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import { cleanItemName } from "../graphql/validate.js";
import { FileInTheWayError, MAX_DEPTH, NameTakenError, type ItemDoc } from "../items/repository.js";
import { categoryOf, cleanMimeType } from "./naming.js";
import { itemFor } from "../items/organize.js";
import { deliveryFor } from "./disposition.js";
import { URL_TTL_SECONDS, type FileStore } from "./store.js";
import { BadZipCursorError, zipManifestPage } from "./zip.js";

/** R17: up to 5 GB per file. */
export const MAX_FILE_SIZE = 5 * 1024 ** 3;
/** Larger files go multipart (design: Uploads). */
export const SINGLE_PUT_MAX = 64 * 1024 ** 2;
export const PART_SIZE = 16 * 1024 ** 2;
/** Folders in one relativePath. */
export const MAX_FOLDERS_IN_PATH = 50;
/** Part URLs per signParts call: the client asks in batches as it goes. */
export const MAX_PARTS_PER_CALL = 100;

export const fileSchema = /* GraphQL */ `
  extend type Query {
    """
    A short-lived link to a file's bytes (R20, R22): 15 minutes, straight from storage. inline asks
    for a preview; it's honored only for types that can't run script (images, PDF, video, audio,
    plain text and markdown), so check inline in the answer. Everything else downloads.
    """
    downloadUrl(id: ID!, inline: Boolean = false): SignedUrl!
    """
    What a folder's zip holds (R21), a page of up to 100 files at a time: every file anywhere below
    the folder, each with its path inside the zip and a link to fetch it (1 hour). The browser
    builds the zip. Pass next as after for the next page; asking for the same page again signs its
    links again.
    """
    zipManifest(folderId: ID!, after: String): ZipManifestPage!
  }

  type ZipManifestPage {
    folderName: String!
    "Files below the folder, on every page (not only this one)."
    totalFiles: Int!
    "Their bytes."
    totalBytes: Float!
    entries: [ZipEntry!]!
    "The cursor for the next page; null on the last."
    next: String
  }

  type ZipEntry {
    "The file's item id."
    id: ID!
    "Its path inside the zip: the folder's name, the folders below it, then the file's name."
    path: String!
    size: Float!
    url: String!
    modifiedAt: DateTime!
  }

  type SignedUrl {
    url: String!
    "When url stops working."
    expiresAt: DateTime!
    "Whether the browser will show it (true) or save it as a download."
    inline: Boolean!
    "The content type storage will answer with."
    contentType: String!
  }

  extend type Mutation {
    """
    Starts uploading a file into a folder (editors; parentId null = the drive's root). A name that's
    taken gets " (1)", " (2)"… With relativePath (a folder upload), the file goes into those folders
    under the parent, creating the ones that don't exist and reusing the ones that do. Returns where
    to send the bytes: one presigned PUT, or for files over 64 MB a multipart upload whose part URLs
    come from signParts. Then call completeUpload.
    """
    beginUpload(input: BeginUploadInput!): UploadTicket!
    "Presigned URLs for parts of a multipart upload (at most 100 per call). Each expires in 15 minutes."
    signParts(itemId: ID!, partNumbers: [Int!]!): [PartUrl!]!
    """
    Finishes an upload once the bytes are in S3: parts (with the ETags S3 returned) are required for
    multipart uploads. The file appears only after S3 confirms its size. Safe to repeat.
    """
    completeUpload(itemId: ID!, parts: [PartInput!]): Item!
    "Cancels an unfinished upload and discards what was sent. False when there's nothing to cancel."
    abortUpload(itemId: ID!): Boolean!
  }

  input BeginUploadInput {
    driveId: ID!
    parentId: ID
    name: String!
    "Bytes, up to 5 GB."
    size: Float!
    "The browser's MIME type; anything invalid becomes application/octet-stream."
    mimeType: String
    "Folder upload: the folders between parentId and the file, such as Trip/Day 1 (without the file's name)."
    relativePath: String
  }

  enum UploadMethod {
    "PUT the whole file to url, with the Content-Type header set to contentType."
    SINGLE
    "Split the file into partCount parts of partSize bytes (the last may be smaller) and PUT each to its signParts URL."
    MULTIPART
  }

  type UploadTicket {
    "The new file, still uploading (its name may differ from the one asked for)."
    item: Item!
    method: UploadMethod!
    "SINGLE only."
    url: String
    contentType: String!
    "MULTIPART only."
    partSize: Int
    partCount: Int
    "When url stops working."
    expiresAt: DateTime!
  }

  type PartUrl {
    partNumber: Int!
    url: String!
  }

  input PartInput {
    partNumber: Int!
    etag: String!
  }
`;

type Ctx = MercuriusContext;

interface Ticket {
  item: ItemDoc;
  method: "SINGLE" | "MULTIPART";
  url: string | null;
  contentType: string;
  partSize: number | null;
  partCount: number | null;
  expiresAt: Date;
}

/**
 * Queues a file for processing (R47). A lost message isn't an upload failure: the file stays
 * pending, and the janitor queues pending files again after an hour.
 */
export async function enqueue(ctx: Ctx, item: ItemDoc): Promise<void> {
  if (!ctx.queue) return;
  try {
    await ctx.queue.enqueue([item._id.toHexString()]);
  } catch (err) {
    ctx.log?.warn({ err, itemId: item._id.toHexString() }, "processing enqueue failed");
  }
}

function files(ctx: Ctx): FileStore {
  if (!ctx.files) throw new Error("file storage not configured");
  return ctx.files;
}

const folderNotFound = () => gqlError("NOT_FOUND", "That folder doesn't exist or you don't have access to it.");
const uploadNotFound = () => gqlError("NOT_FOUND", "That upload doesn't exist or has already finished.");

const partCount = (size: number, partSize: number) => Math.max(1, Math.ceil(size / partSize));

/**
 * The caller's own unfinished upload, in a drive they can still upload to. Anyone else, or an
 * upload that's finished or gone, gets NOT_FOUND.
 */
async function loadUpload(ctx: Ctx, itemId: string): Promise<{ item: ItemDoc; drive: DriveDoc }> {
  const { drives, items } = repos(ctx);
  const item = await items.findById(itemId);
  if (!item || item.kind !== "file" || item.uploaderId !== ctx.auth.userId) throw uploadNotFound();
  const drive = await drives.findById(item.driveId);
  if (!drive || drive.deletedAt) throw uploadNotFound();
  const parent = item.parentId ? await items.findById(item.parentId) : null;
  if (!can(await roleOn(ctx, drive, parent), "upload")) throw uploadNotFound();
  return { item, drive };
}

/** Throws away an upload that can't complete: its bytes in S3 and its item. */
async function discard(ctx: Ctx, item: ItemDoc): Promise<void> {
  const store = files(ctx);
  if (item.upload) await store.abortMultipart(item.s3Key!, item.upload.uploadId);
  await store.delete(item.s3Key!);
  await repos(ctx).items.deleteUploading(item._id);
}

export const fileResolvers = {
  Query: {
    downloadUrl: async (_root: unknown, args: { id: string; inline?: boolean | null }, ctx: Ctx) => {
      const { item } = await itemFor(ctx, args.id, args.inline ? "preview" : "download");
      if (item.kind !== "file" || !item.s3Key) throw gqlError("BAD_USER_INPUT", "Only files can be downloaded. Folders download as a zip.");
      const delivery = deliveryFor(item.name, item.mimeType, !!args.inline);
      const url = await files(ctx).presignGet(item.s3Key, delivery);
      return { url, expiresAt: new Date(Date.now() + URL_TTL_SECONDS * 1000), inline: delivery.inline, contentType: delivery.contentType };
    },
    zipManifest: async (_root: unknown, args: { folderId: string; after?: string | null }, ctx: Ctx) => {
      const { item } = await itemFor(ctx, args.folderId, "download");
      if (item.kind !== "folder") throw gqlError("BAD_USER_INPUT", "Only folders download as a zip.");
      try {
        return await zipManifestPage(repos(ctx).items, files(ctx), item, args.after ?? undefined);
      } catch (err) {
        if (err instanceof BadZipCursorError) throw gqlError("BAD_USER_INPUT", "That page cursor isn't valid.");
        throw err;
      }
    },
  },

  Mutation: {
    beginUpload: async (
      _root: unknown,
      {
        input,
      }: { input: { driveId: string; parentId?: string | null; name: string; size: number; mimeType?: string | null; relativePath?: string | null } },
      ctx: Ctx,
    ): Promise<Ticket> => {
      const { drives, items } = repos(ctx);
      const store = files(ctx);
      const drive = await drives.findById(input.driveId);
      if (!drive || drive.deletedAt) throw folderNotFound();
      let parent: ItemDoc | null = null;
      if (input.parentId) {
        parent = await items.findById(input.parentId);
        if (!parent || parent.kind !== "folder" || parent.trashed || !parent.driveId.equals(drive._id)) throw folderNotFound();
      }
      const role = await roleOn(ctx, drive, parent);
      if (role === "none") throw folderNotFound();
      if (!can(role, "upload")) throw gqlError("FORBIDDEN", "You can view this folder but not upload to it.");

      const name = cleanItemName(input.name, "File name");
      const { size } = input;
      if (!Number.isInteger(size) || size < 0) throw gqlError("BAD_USER_INPUT", "size must be a whole number of bytes.");
      if (size > MAX_FILE_SIZE) throw gqlError("BAD_USER_INPUT", "Files can be at most 5 GB.", { reason: "TOO_LARGE" });
      const mimeType = cleanMimeType(input.mimeType);

      // Folder upload: walk (and create) the folders under the parent.
      const segments = (input.relativePath ?? "").split("/").filter((p) => p !== "");
      if (segments.length > MAX_FOLDERS_IN_PATH) {
        throw gqlError("BAD_USER_INPUT", `A folder upload can be at most ${MAX_FOLDERS_IN_PATH} folders deep.`);
      }
      const folderNames = segments.map((p) => cleanItemName(p, "Folder name"));
      if ((parent?.ancestors.length ?? -1) + 1 + folderNames.length >= MAX_DEPTH) {
        throw gqlError("BAD_USER_INPUT", `Folders can be nested at most ${MAX_DEPTH} levels deep.`);
      }
      for (const folderName of folderNames) {
        try {
          parent = await items.ensureFolder({
            driveId: drive._id,
            parent,
            name: folderName,
            userId: ctx.auth.userId,
            userName: ctx.auth.name ?? ctx.auth.email,
          });
        } catch (err) {
          if (err instanceof FileInTheWayError) {
            throw gqlError("CONFLICT", `A file named "${folderName}" is where the folder "${err.path}" would go. Rename it, then try again.`, {
              reason: "FILE_IN_THE_WAY",
            });
          }
          throw err;
        }
      }

      let item: ItemDoc;
      try {
        item = await items.insertUploading({
          _id: new ObjectId(),
          driveId: drive._id,
          parent,
          name,
          size,
          mimeType,
          category: categoryOf(name, mimeType),
          userId: ctx.auth.userId,
          userName: ctx.auth.name ?? ctx.auth.email,
        });
      } catch (err) {
        if (err instanceof NameTakenError) throw gqlError("CONFLICT", `Too many files named "${name}" here.`, { reason: "NAME_TAKEN" });
        throw err;
      }

      const expiresAt = new Date(Date.now() + URL_TTL_SECONDS * 1000);
      if (size <= SINGLE_PUT_MAX) {
        const url = await store.presignPut(item.s3Key!, mimeType, size);
        return { item, method: "SINGLE", url, contentType: mimeType, partSize: null, partCount: null, expiresAt };
      }
      try {
        const uploadId = await store.createMultipart(item.s3Key!, mimeType);
        await items.setMultipart(item._id, { uploadId, partSize: PART_SIZE });
      } catch (err) {
        await items.deleteUploading(item._id);
        throw err;
      }
      return {
        item,
        method: "MULTIPART",
        url: null,
        contentType: mimeType,
        partSize: PART_SIZE,
        partCount: partCount(size, PART_SIZE),
        expiresAt,
      };
    },

    signParts: async (_root: unknown, args: { itemId: string; partNumbers: number[] }, ctx: Ctx) => {
      const { item } = await loadUpload(ctx, args.itemId);
      if (item.uploadStatus !== "uploading" || !item.upload) throw uploadNotFound();
      const count = partCount(item.size!, item.upload.partSize);
      const numbers = [...new Set(args.partNumbers)];
      if (numbers.length === 0 || numbers.length > MAX_PARTS_PER_CALL) {
        throw gqlError("BAD_USER_INPUT", `Ask for between 1 and ${MAX_PARTS_PER_CALL} parts at a time.`);
      }
      if (numbers.some((n) => !Number.isInteger(n) || n < 1 || n > count)) {
        throw gqlError("BAD_USER_INPUT", `Part numbers must be between 1 and ${count}.`);
      }
      const store = files(ctx);
      const { uploadId } = item.upload;
      return Promise.all(numbers.map(async (partNumber) => ({ partNumber, url: await store.presignPart(item.s3Key!, uploadId, partNumber) })));
    },

    completeUpload: async (
      _root: unknown,
      args: { itemId: string; parts?: { partNumber: number; etag: string }[] | null },
      ctx: Ctx,
    ): Promise<ItemDoc> => {
      const { item, drive } = await loadUpload(ctx, args.itemId);
      // A repeat after a lost response: the first call already finished it.
      if (item.uploadStatus === "ready") return item;
      const store = files(ctx);
      const key = item.s3Key!;

      if (item.upload) {
        const count = partCount(item.size!, item.upload.partSize);
        const parts = [...(args.parts ?? [])].sort((a, b) => a.partNumber - b.partNumber);
        if (parts.length !== count || parts.some((p, i) => p.partNumber !== i + 1 || !p.etag)) {
          throw gqlError("BAD_USER_INPUT", `Send all ${count} parts, numbered 1 to ${count}, with their ETags.`, { reason: "UPLOAD_INCOMPLETE" });
        }
        // S3 refuses when a part is missing or its ETag doesn't match. The upload stays open, so the
        // client can resend those parts and try again.
        if (!(await store.completeMultipart(key, item.upload.uploadId, parts))) {
          // A concurrent repeat may have completed it between our read and S3's answer.
          const now = await repos(ctx).items.findById(item._id);
          if (now?.uploadStatus === "ready") return now;
          // Or an earlier call assembled the parts and then failed before marking the file ready:
          // the upload is gone but the object is whole, so finish below.
          if ((await store.size(key)) !== item.size) {
            throw gqlError("CONFLICT", "Some parts didn't arrive. Upload them again, then retry.", { reason: "UPLOAD_INCOMPLETE" });
          }
        }
      }

      // N5: the upload counts only once S3 has the object at the declared size.
      const stored = await store.size(key);
      if (stored === undefined) {
        throw gqlError("CONFLICT", "The file hasn't reached storage yet. Upload it, then retry.", { reason: "UPLOAD_INCOMPLETE" });
      }
      if (stored !== item.size) {
        await discard(ctx, item);
        throw gqlError("CONFLICT", `Storage received ${stored} bytes instead of ${item.size}. Upload the file again.`, {
          reason: "SIZE_MISMATCH",
        });
      }

      const ready = await repos(ctx).items.markReady(item._id);
      if (!ready) {
        const now = await repos(ctx).items.findById(item._id);
        if (now?.uploadStatus === "ready") return now;
        throw uploadNotFound();
      }
      // Counted once: only the call that moved it to ready adds its bytes.
      await repos(ctx).drives.addBytes(drive._id, ready.size!);
      await enqueue(ctx, ready);
      return ready;
    },

    abortUpload: async (_root: unknown, args: { itemId: string }, ctx: Ctx): Promise<boolean> => {
      const { items } = repos(ctx);
      const item = await items.findById(args.itemId);
      if (!item || item.kind !== "file" || item.uploaderId !== ctx.auth.userId || item.uploadStatus !== "uploading") return false;
      await discard(ctx, item);
      return true;
    },
  },
};
