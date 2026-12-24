import { MongoServerError, ObjectId, type Collection, type Db, type Document, type Filter, type Sort } from "mongodb";
import { escapeRegex } from "../db/regex.js";
import { extensionOf, withCopyNumber } from "../files/naming.js";
import { NAME_COLLATION } from "./collation.js";
import type { SortSpec } from "./sort.js";
import { afterCursor, cursorValues, keysFor, type Cursor } from "./sort.js";

export interface FolderRef {
  _id: ObjectId;
  name: string;
}

/** Files and folders share one collection, so listing, search and trash treat them alike. */
export interface ItemDoc {
  _id: ObjectId;
  driveId: ObjectId;
  kind: "file" | "folder";
  name: string;
  /** null = drive root. */
  parentId: ObjectId | null;
  /** Root → parent, so the full path is on the item. */
  ancestors: FolderRef[];
  /** Ancestor names joined with " / ", for search. */
  pathText: string;
  uploaderId: string;
  uploaderName: string;
  lastEditorId: string;
  createdAt: Date;
  modifiedAt: Date;
  // Files only (task 13 on).
  mimeType?: string;
  ext?: string;
  category?: string;
  size?: number;
  /** drives/{driveId}/{itemId}: never changes, so renames and moves don't touch S3. */
  s3Key?: string;
  uploadStatus?: "uploading" | "ready";
  /** In-flight multipart uploads only. */
  upload?: { uploadId: string; partSize: number };
  /** While uploading: when the browser last showed signs of life (beginUpload, signParts). */
  uploadActiveAt?: Date;
  // Metadata (files and folders). Fields match childhood-archive's catalog (N9).
  tags: { name: string; source: MetadataSource }[];
  description?: { value: string; source: MetadataSource };
  people?: string[];
  place?: string;
  /** When it's from, as YYYY, YYYY-MM or YYYY-MM-DD (not when it was uploaded). */
  date?: string;
  // Processing (task 28): text for search and thumbnails, done by the processor Lambda.
  processing?: Processing;
  /** Text pulled out of the file, cut to 100 KB for search; the full text is at textKey. */
  extractedText?: string;
  textKey?: string;
  /** Thumbnail objects (webp), when the file is an image the processor could read. */
  thumbs?: { small: string; large: string };
  // Privacy (R56): "Don't read contents".
  /** Set by someone on this item: its contents (and, for a folder, everything inside) aren't read. */
  skipContents?: true;
  /** Whether this item's contents are kept unread: it or a folder above it has skipContents. Kept up to date by syncPrivacy. */
  contentsPrivate?: true;
  // Trash.
  trashed: boolean;
  trashedAt?: Date;
  trashedBy?: string;
  /** The item the user trashed (itself, or the folder it was in when that was trashed). */
  trashRootId?: ObjectId;
  /** Set only on the item the user trashed: what the Trash view lists. */
  trashRoot?: true;
}

export type MetadataSource = "user" | "ai";

export type ProcessingStatus = "pending" | "processing" | "done" | "failed" | "skipped";

export interface Processing {
  status: ProcessingStatus;
  /** Why it failed, or why it was skipped (a person-readable sentence). */
  error?: string;
  /** Runs started so far, retries included. */
  attempts: number;
  updatedAt: Date;
  /** When the current run started (status "processing"). */
  startedAt?: Date;
  /** What the AI step did on the last run (R48, R49; N6). */
  ai?: AiStatus;
}

/**
 * done: described (and OCR'd); off: switched off or not set up; limit: this month's cap was reached;
 * failed: Claude errored or declined; none: nothing to send (no text, or a skipped type);
 * private: "Don't read contents" is on, so no text was read and nothing went to AI (R56).
 */
export type AiStatus = "done" | "off" | "limit" | "failed" | "none" | "private";

/** A run still "processing" after this long has died (the Lambda's limit is 15 minutes). */
export const STUCK_PROCESSING_MS = 20 * 60 * 1000;

/** A user's edit: fields given are set (null or empty clears them); fields left out don't change. */
export interface MetadataChange {
  description?: string | null;
  tags?: string[];
  people?: string[];
  place?: string | null;
  date?: string | null;
}

export const MAX_DEPTH = 100;

/** pathText from the (already updated) ancestors, inside an update pipeline. */
const PATH_TEXT = {
  $reduce: {
    input: "$ancestors.name",
    initialValue: "",
    in: { $cond: [{ $eq: ["$$value", ""] }, "$$this", { $concat: ["$$value", " / ", "$$this"] }] },
  },
};
const pathTextOf = (ancestors: FolderRef[]) => ancestors.map((a) => a.name).join(" / ");

export class NameTakenError extends Error {}

/** A file is where a folder upload needs a folder of the same name. */
export class FileInTheWayError extends Error {
  constructor(readonly path: string) {
    super(path);
  }
}

/** How many " (n)" names to try before giving up on an upload's name. */
const MAX_COPY_NUMBER = 1000;

/** "photo.jpg", 1 → "photo (restored).jpg"; 2 → "photo (restored 2).jpg". Folders keep any dot in their name. */
export function restoredName(name: string, kind: ItemDoc["kind"], n: number): string {
  const suffix = n === 1 ? " (restored)" : ` (restored ${n})`;
  const ext = kind === "file" ? extensionOf(name) : "";
  return ext ? `${name.slice(0, -(ext.length + 1))}${suffix}${name.slice(-(ext.length + 1))}` : `${name}${suffix}`;
}

export class ItemsRepository {
  constructor(
    private readonly db: () => Promise<Db>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async collection(): Promise<Collection<ItemDoc>> {
    return (await this.db()).collection<ItemDoc>("items");
  }

  static async ensureIndexes(db: Db): Promise<void> {
    await db.collection<ItemDoc>("items").createIndexes([
      // Folder listings (R13, R14), sorted by name with the name collation.
      // Ends with _id, the tiebreak, so a page is read in index order, not sorted in memory (N4).
      { key: { driveId: 1, parentId: 1, trashed: 1, kind: 1, name: 1, _id: 1 }, name: "listing_sorted", collation: NAME_COLLATION },
      // Names are unique within a folder among items not in the trash.
      {
        key: { driveId: 1, parentId: 1, name: 1 },
        name: "unique_name_in_folder",
        unique: true,
        partialFilterExpression: { trashed: false },
        collation: NAME_COLLATION,
      },
      // Subtree operations: moves, renames, trash, shares that cover descendants.
      { key: { "ancestors._id": 1 }, name: "ancestors" },
      // Recent (R36): the whole sort, so a page is read in order instead of sorted in memory (N4).
      { key: { driveId: 1, trashed: 1, modifiedAt: -1, _id: -1 }, name: "recent_sorted" },
      // The janitor: Trash entries older than 30 days (R26), and uploads that never finished.
      { key: { trashedAt: 1 }, name: "trash_expiry", partialFilterExpression: { trashRoot: true } },
      { key: { createdAt: 1 }, name: "stale_uploads", partialFilterExpression: { uploadStatus: "uploading" } },
      // Purging a deleted drive, and recomputing each drive's bytesUsed.
      { key: { driveId: 1, kind: 1, uploadStatus: 1 }, name: "drive_files" },
      // The janitor's sweep for files that need (re)queueing for processing.
      { key: { "processing.status": 1, "processing.updatedAt": 1 }, name: "processing_status" },
      // The Trash view (R24): what each drive's users trashed, newest first.
      {
        key: { driveId: 1, trashedAt: -1, _id: -1 },
        name: "trash_roots",
        partialFilterExpression: { trashRoot: true },
      },
      // Restoring: everything that went to the trash with an item.
      { key: { trashRootId: 1 }, name: "trash_root_id", partialFilterExpression: { trashed: true } },
    ]);
    // Replaced by recent_sorted and listing_sorted (2026-12-23).
    for (const old of ["recent", "listing"]) await db.collection("items").dropIndex(old).catch(() => {});
  }

  async findById(id: string | ObjectId): Promise<ItemDoc | null> {
    if (typeof id === "string" && !ObjectId.isValid(id)) return null;
    return (await this.collection()).findOne({ _id: new ObjectId(id) });
  }

  async findByIds(ids: ObjectId[]): Promise<Map<string, ItemDoc>> {
    if (!ids.length) return new Map();
    const docs = await (await this.collection()).find({ _id: { $in: ids } }).toArray();
    return new Map(docs.map((d) => [d._id.toHexString(), d]));
  }

  /** Inserts a folder. Throws NameTakenError when the folder already has an item with that name. */
  async createFolder(input: {
    driveId: ObjectId;
    parent: ItemDoc | null;
    name: string;
    userId: string;
    userName: string;
  }): Promise<ItemDoc> {
    const now = this.now();
    const ancestors: FolderRef[] = input.parent
      ? [...input.parent.ancestors, { _id: input.parent._id, name: input.parent.name }]
      : [];
    const doc: ItemDoc = {
      _id: new ObjectId(),
      driveId: input.driveId,
      kind: "folder",
      name: input.name,
      parentId: input.parent?._id ?? null,
      ancestors,
      pathText: ancestors.map((a) => a.name).join(" / "),
      uploaderId: input.userId,
      uploaderName: input.userName,
      lastEditorId: input.userId,
      createdAt: now,
      modifiedAt: now,
      tags: [],
      ...(input.parent?.contentsPrivate ? { contentsPrivate: true as const } : {}),
      trashed: false,
    };
    try {
      await (await this.collection()).insertOne(doc);
    } catch (err) {
      if (err instanceof MongoServerError && err.code === 11000) throw new NameTakenError(input.name);
      throw err;
    }
    return doc;
  }

  /**
   * Renames an item. A folder's new name is written into its descendants' paths too. Files get their
   * extension and category from the new name. Throws NameTakenError on a clash in the folder.
   */
  async rename(item: ItemDoc, name: string, userId: string, fileFields: Partial<Pick<ItemDoc, "ext" | "category">> = {}): Promise<ItemDoc> {
    const items = await this.collection();
    let updated: ItemDoc | null;
    try {
      updated = await items.findOneAndUpdate(
        { _id: item._id },
        { $set: { name, modifiedAt: this.now(), lastEditorId: userId, ...fileFields } },
        { returnDocument: "after" },
      );
    } catch (err) {
      if (err instanceof MongoServerError && err.code === 11000) throw new NameTakenError(name);
      throw err;
    }
    if (item.kind === "folder") {
      await items.updateMany({ "ancestors._id": item._id }, [
        {
          $set: {
            ancestors: {
              $map: {
                input: "$ancestors",
                as: "a",
                // $literal: a name starting with "$" must stay a name, not a field path.
                in: { $cond: [{ $eq: ["$$a._id", item._id] }, { _id: "$$a._id", name: { $literal: name } }, "$$a"] },
              },
            },
          },
        },
        { $set: { pathText: PATH_TEXT } },
      ]);
    }
    return updated ?? item;
  }

  /**
   * Moves an item under `parent` (null = the drive's root) in the same drive. Its descendants' paths
   * get the new prefix. The item moves first, so a name clash (NameTakenError) changes nothing.
   */
  async move(item: ItemDoc, parent: ItemDoc | null, userId: string): Promise<ItemDoc> {
    const items = await this.collection();
    const ancestors: FolderRef[] = parent ? [...parent.ancestors, { _id: parent._id, name: parent.name }] : [];
    let updated: ItemDoc | null;
    try {
      updated = await items.findOneAndUpdate(
        { _id: item._id },
        { $set: { parentId: parent?._id ?? null, ancestors, pathText: pathTextOf(ancestors), modifiedAt: this.now(), lastEditorId: userId } },
        { returnDocument: "after" },
      );
    } catch (err) {
      if (err instanceof MongoServerError && err.code === 11000) throw new NameTakenError(item.name);
      throw err;
    }
    if (item.kind === "folder" && updated) await this.rewritePaths(items, updated);
    return updated ?? item;
  }

  /** Of these names, the ones already used in the folder (ignoring case, like the unique index). */
  async namesTaken(driveId: ObjectId, parentId: ObjectId | null, names: string[], except: ObjectId[] = []): Promise<string[]> {
    if (!names.length) return [];
    const found = await (await this.collection())
      .find({ driveId, parentId, trashed: false, name: { $in: names }, _id: { $nin: except } }, { projection: { name: 1 } })
      .collation(NAME_COLLATION)
      .toArray();
    return found.map((d) => d.name);
  }

  /** How many levels sit below a folder (0 when it's empty or holds only files at its top). */
  async depthBelow(folder: ItemDoc): Promise<number> {
    const [deepest] = await (await this.collection())
      .aggregate<{ depth: number }>([
        { $match: { "ancestors._id": folder._id } },
        { $project: { depth: { $size: "$ancestors" } } },
        { $sort: { depth: -1 } },
        { $limit: 1 },
      ])
      .toArray();
    return deepest ? deepest.depth - folder.ancestors.length : 0;
  }

  /** Applies a user's metadata edit; what they set is marked source "user", so AI never overwrites it (R50). */
  async updateMetadata(item: ItemDoc, change: MetadataChange, userId: string): Promise<ItemDoc> {
    const $set: Record<string, unknown> = { modifiedAt: this.now(), lastEditorId: userId };
    const $unset: Record<string, ""> = {};
    const setOrClear = (field: string, value: unknown, empty: boolean) => {
      if (empty) $unset[field] = "";
      else $set[field] = value;
    };
    if (change.description !== undefined) {
      setOrClear("description", { value: change.description, source: "user" }, !change.description);
    }
    if (change.tags !== undefined) $set.tags = change.tags.map((name) => ({ name, source: "user" as const }));
    if (change.people !== undefined) setOrClear("people", change.people, change.people.length === 0);
    if (change.place !== undefined) setOrClear("place", change.place, !change.place);
    if (change.date !== undefined) setOrClear("date", change.date, !change.date);
    const updated = await (await this.collection()).findOneAndUpdate(
      { _id: item._id },
      Object.keys($unset).length ? { $set, $unset } : { $set },
      { returnDocument: "after" },
    );
    return updated ?? item;
  }

  /**
   * Moves an item and everything in it to the trash (R24). Things inside that were already in the
   * trash keep their own entry. The item goes first, so a concurrent trash of it does nothing; false
   * when it was already in the trash.
   */
  async trash(item: ItemDoc, userId: string): Promise<boolean> {
    const items = await this.collection();
    const set = { trashed: true, trashedAt: this.now(), trashedBy: userId, trashRootId: item._id };
    const res = await items.updateOne({ _id: item._id, trashed: false }, { $set: { ...set, trashRoot: true as const } });
    if (res.modifiedCount === 0) return false;
    if (item.kind === "folder") await items.updateMany({ "ancestors._id": item._id, trashed: false }, { $set: set });
    return true;
  }

  /**
   * Brings a trashed item and what went to the trash with it back (R25), into `parent` (its original
   * folder, or null for the drive's root when that folder is gone). A name that's taken there gets
   * " (restored)", then " (restored 2)" and so on. What was inside comes back first: if this stops
   * partway, the item is still in the trash and restoring it again finishes the job. Returns null
   * when the item isn't in the trash any more.
   */
  async restore(root: ItemDoc, parent: ItemDoc | null): Promise<ItemDoc | null> {
    const items = await this.collection();
    const untrash = { $unset: { trashedAt: "", trashedBy: "", trashRootId: "", trashRoot: "" } } as const;
    await items.updateMany({ trashRootId: root._id, trashed: true, _id: { $ne: root._id } }, { $set: { trashed: false }, ...untrash });

    const ancestors: FolderRef[] = parent ? [...parent.ancestors, { _id: parent._id, name: parent.name }] : [];
    const parentId = parent?._id ?? null;
    const moved = !(parentId && root.parentId ? parentId.equals(root.parentId) : parentId === root.parentId);
    let restored: ItemDoc | null = null;
    for (let n = 0; n <= MAX_COPY_NUMBER && !restored; n++) {
      const name = n === 0 ? root.name : restoredName(root.name, root.kind, n);
      try {
        restored = await items.findOneAndUpdate(
          { _id: root._id, trashRoot: true },
          { $set: { trashed: false, name, parentId, ancestors, pathText: pathTextOf(ancestors) }, ...untrash },
          { returnDocument: "after" },
        );
        if (!restored) return null;
      } catch (err) {
        if (!(err instanceof MongoServerError && err.code === 11000)) throw err;
      }
    }
    if (!restored) throw new NameTakenError(root.name);
    if (root.kind === "folder" && (moved || restored.name !== root.name)) await this.rewritePaths(items, restored);
    return restored;
  }

  /** Rewrites the paths below a folder after the folder moved or was renamed. */
  private async rewritePaths(items: Collection<ItemDoc>, folder: ItemDoc): Promise<void> {
    const prefix = [...folder.ancestors, { _id: folder._id, name: folder.name }];
    await items.updateMany({ "ancestors._id": folder._id }, [
      {
        $set: {
          ancestors: {
            $concatArrays: [
              { $literal: prefix },
              { $slice: ["$ancestors", { $add: [{ $indexOfArray: ["$ancestors._id", folder._id] }, 1] }, MAX_DEPTH + 1] },
            ],
          },
        },
      },
      { $set: { pathText: PATH_TEXT } },
    ]);
  }

  /** One page of a drive's trash: what people trashed (not what was inside), newest first. */
  async listTrash(driveId: ObjectId, limit: number, after?: { trashedAt: Date; id: ObjectId }): Promise<ItemDoc[]> {
    const filter: Filter<ItemDoc> = { driveId, trashRoot: true };
    if (after) {
      filter.$or = [{ trashedAt: { $lt: after.trashedAt } }, { trashedAt: after.trashedAt, _id: { $lt: after.id } }];
    }
    return (await this.collection()).find(filter).sort({ trashedAt: -1, _id: -1 }).limit(limit).toArray();
  }

  /**
   * Up to `limit` items of a subtree to purge. Everything below the root comes first and the root
   * last, so its Trash entry stays until the very end and a purge that stops partway can be rerun.
   */
  async purgeBatch(rootId: ObjectId, limit: number): Promise<ItemDoc[]> {
    const items = await this.collection();
    const below = await items.find({ "ancestors._id": rootId }).limit(limit).toArray();
    if (below.length) return below;
    return items.find({ _id: rootId }).toArray();
  }

  /**
   * Recent (R36): finished files, not in the trash, in the caller's drives or under what's shared
   * with them, most recently changed first. byUserId keeps only the ones that person last changed (R37).
   */
  async listRecent(input: {
    driveIds: ObjectId[];
    sharedRootIds: ObjectId[];
    excludeDriveIds: ObjectId[];
    byUserId?: string;
    limit: number;
    after?: { modifiedAt: Date; id: ObjectId };
  }): Promise<ItemDoc[]> {
    const base: Filter<ItemDoc> = { kind: "file", trashed: false, uploadStatus: "ready" };
    if (input.byUserId) base.lastEditorId = input.byUserId;
    const after: Filter<ItemDoc>[] = input.after
      ? [{ $or: [{ modifiedAt: { $lt: input.after.modifiedAt } }, { modifiedAt: input.after.modifiedAt, _id: { $lt: input.after.id } }] }]
      : [];
    const items = await this.collection();
    const page = (filter: Filter<ItemDoc>) => items.find(filter).sort({ modifiedAt: -1, _id: -1 }).limit(input.limit).toArray();
    // Two queries, each read in index order (N4); one $or across both makes Mongo sort everything in memory.
    const own = page({ ...base, $and: [{ driveId: { $in: input.driveIds } }, ...after] });
    if (!input.sharedRootIds.length) return own;
    const reach = { $or: [{ _id: { $in: input.sharedRootIds } }, { "ancestors._id": { $in: input.sharedRootIds } }] };
    const shared = page({ ...base, $and: [reach, ...after, ...(input.excludeDriveIds.length ? [{ driveId: { $nin: input.excludeDriveIds } }] : [])] });
    const seen = new Set<string>();
    return [...(await own), ...(await shared)]
      .filter((d) => (seen.has(d._id.toHexString()) ? false : (seen.add(d._id.toHexString()), true)))
      .sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime() || (b._id.toHexString() < a._id.toHexString() ? -1 : 1))
      .slice(0, input.limit);
  }

  /** Trash entries trashed before `before`, oldest first, after a previous page's last entry (R26). */
  async trashEntriesBefore(before: Date, limit: number, after?: ItemDoc): Promise<ItemDoc[]> {
    const filter: Filter<ItemDoc> = { trashRoot: true, trashedAt: { $lt: before } };
    if (after?.trashedAt) {
      filter.$or = [{ trashedAt: { $gt: after.trashedAt, $lt: before } }, { trashedAt: after.trashedAt, _id: { $gt: after._id } }];
    }
    return (await this.collection()).find(filter).sort({ trashedAt: 1, _id: 1 }).limit(limit).toArray();
  }

  /** How many items purging this entry would delete (itself and everything below it). */
  async subtreeSize(rootId: ObjectId): Promise<number> {
    return (await this.collection()).countDocuments({ $or: [{ _id: rootId }, { "ancestors._id": rootId }] });
  }

  /** Ready, untrashed files anywhere below a folder, in _id order after `after` (zip downloads). */
  async filesUnder(folderId: ObjectId, after: ObjectId | undefined, limit: number): Promise<ItemDoc[]> {
    return (await this.collection())
      .find({ "ancestors._id": folderId, kind: "file", trashed: false, uploadStatus: "ready", ...(after ? { _id: { $gt: after } } : {}) })
      .sort({ _id: 1 })
      .limit(limit)
      .toArray();
  }

  /** How many ready, untrashed files are below a folder, and their bytes. */
  async totalsUnder(folderId: ObjectId): Promise<{ files: number; bytes: number }> {
    const [row] = await (await this.collection())
      .aggregate<{ files: number; bytes: number }>([
        { $match: { "ancestors._id": folderId, kind: "file", trashed: false, uploadStatus: "ready" } },
        { $group: { _id: null, files: { $sum: 1 }, bytes: { $sum: { $ifNull: ["$size", 0] } } } },
      ])
      .toArray();
    return { files: row?.files ?? 0, bytes: row?.bytes ?? 0 };
  }

  /** Up to `limit` items of a drive, for purging a deleted drive. */
  async driveBatch(driveId: ObjectId, limit: number): Promise<ItemDoc[]> {
    return (await this.collection()).find({ driveId }).limit(limit).toArray();
  }

  async countInDrive(driveId: ObjectId): Promise<number> {
    return (await this.collection()).countDocuments({ driveId });
  }

  /** Uploads started before `before` that never finished. */
  async staleUploads(before: Date, limit: number): Promise<ItemDoc[]> {
    return (await this.collection()).find({ uploadStatus: "uploading", createdAt: { $lt: before } }).limit(limit).toArray();
  }

  /** Stored bytes of finished files per drive, trash included: what bytesUsed should be. */
  async bytesByDrive(): Promise<Map<string, number>> {
    const rows = await (await this.collection())
      .aggregate<{ _id: ObjectId; bytes: number }>([
        { $match: { kind: "file", uploadStatus: "ready" } },
        { $group: { _id: "$driveId", bytes: { $sum: { $ifNull: ["$size", 0] } } } },
      ])
      .toArray();
    return new Map(rows.map((r) => [r._id.toHexString(), r.bytes]));
  }

  async deleteByIds(ids: ObjectId[]): Promise<void> {
    if (ids.length) await (await this.collection()).deleteMany({ _id: { $in: ids } });
  }

  /** Runs an Atlas Search pipeline over items (search/query.ts builds it). */
  async aggregate<T extends Document>(pipeline: Document[]): Promise<T[]> {
    return (await this.collection()).aggregate<T>(pipeline).toArray();
  }

  /**
   * The folder with this name in `parent`, created if it isn't there. Safe under concurrency: many
   * files of one folder upload ask for the same new folders at once, and the unique name index
   * makes all but one insert fail; those read the winner's folder. Throws FileInTheWayError when
   * the name belongs to a file.
   */
  async ensureFolder(input: {
    driveId: ObjectId;
    parent: ItemDoc | null;
    name: string;
    userId: string;
    userName: string;
  }): Promise<ItemDoc> {
    const items = await this.collection();
    const find = () =>
      items.findOne({ driveId: input.driveId, parentId: input.parent?._id ?? null, name: input.name, trashed: false }, { collation: NAME_COLLATION });
    const check = (doc: ItemDoc) => {
      if (doc.kind !== "folder") {
        throw new FileInTheWayError([...(input.parent ? [...input.parent.ancestors.map((a) => a.name), input.parent.name] : []), input.name].join("/"));
      }
      return doc;
    };
    const existing = await find();
    if (existing) return check(existing);
    try {
      return await this.createFolder(input);
    } catch (err) {
      if (!(err instanceof NameTakenError)) throw err;
      const winner = await find();
      if (!winner) throw err;
      return check(winner);
    }
  }

  /**
   * Inserts a file that is about to be uploaded (uploadStatus "uploading", hidden from listings).
   * When the folder already has something with that name, the file becomes "name (1).ext",
   * "name (2).ext" and so on: the first free number.
   */
  async insertUploading(input: {
    _id: ObjectId;
    driveId: ObjectId;
    parent: ItemDoc | null;
    name: string;
    size: number;
    mimeType: string;
    category: string;
    userId: string;
    userName: string;
    /** "Don't read contents" set on the file itself from the start (R56). */
    skipContents?: boolean;
  }): Promise<ItemDoc> {
    const items = await this.collection();
    const now = this.now();
    const ancestors: FolderRef[] = input.parent
      ? [...input.parent.ancestors, { _id: input.parent._id, name: input.parent.name }]
      : [];
    const parentId = input.parent?._id ?? null;
    const taken = await this.copyNamesTaken(items, input.driveId, parentId, input.name);
    for (let n = 0; n <= MAX_COPY_NUMBER; n++) {
      const name = n === 0 ? input.name : withCopyNumber(input.name, n);
      if (taken.has(name.toLowerCase())) continue;
      const doc: ItemDoc = {
        _id: input._id,
        driveId: input.driveId,
        kind: "file",
        name,
        parentId,
        ancestors,
        pathText: ancestors.map((a) => a.name).join(" / "),
        uploaderId: input.userId,
        uploaderName: input.userName,
        lastEditorId: input.userId,
        createdAt: now,
        modifiedAt: now,
        mimeType: input.mimeType,
        ext: extensionOf(name),
        category: input.category,
        size: input.size,
        s3Key: `drives/${input.driveId.toHexString()}/${input._id.toHexString()}`,
        uploadStatus: "uploading",
        uploadActiveAt: now,
        tags: [],
        ...(input.skipContents ? { skipContents: true as const } : {}),
        ...(input.skipContents || input.parent?.contentsPrivate ? { contentsPrivate: true as const } : {}),
        trashed: false,
      };
      try {
        await items.insertOne(doc);
        return doc;
      } catch (err) {
        // Someone took this name meanwhile (or it collates equal to one we didn't see): try the next.
        if (!(err instanceof MongoServerError && err.code === 11000)) throw err;
      }
    }
    throw new NameTakenError(input.name);
  }

  /** Lowercased names in the folder that are `name` or a numbered copy of it. */
  private async copyNamesTaken(items: Collection<ItemDoc>, driveId: ObjectId, parentId: ObjectId | null, name: string) {
    const ext = extensionOf(name);
    const stem = ext ? name.slice(0, -(ext.length + 1)) : name;
    const pattern = `^${escapeRegex(stem)}( \\(\\d+\\))?${ext ? escapeRegex(`.${ext}`) : ""}$`;
    const docs = await items
      .find({ driveId, parentId, trashed: false, name: { $regex: pattern, $options: "i" } }, { projection: { name: 1 } })
      .toArray();
    return new Set(docs.map((d) => d.name.toLowerCase()));
  }

  /** Notes that an upload is still going (it asked for more part links). */
  async touchUpload(id: ObjectId): Promise<void> {
    await (await this.collection()).updateOne({ _id: id, uploadStatus: "uploading" }, { $set: { uploadActiveAt: this.now() } });
  }

  /** Unfinished uploads in a folder that hold any of these names (ignoring case, like the unique index). */
  async uploadsNamed(driveId: ObjectId, parentId: ObjectId | null, names: string[]): Promise<ItemDoc[]> {
    if (!names.length) return [];
    return (await this.collection())
      .find({ driveId, parentId, trashed: false, uploadStatus: "uploading", name: { $in: names } })
      .collation(NAME_COLLATION)
      .toArray();
  }

  async setMultipart(id: ObjectId, upload: { uploadId: string; partSize: number }): Promise<void> {
    await (await this.collection()).updateOne({ _id: id, uploadStatus: "uploading" }, { $set: { upload, uploadActiveAt: this.now() } });
  }

  /**
   * uploading → ready, once S3 has confirmed the bytes. Returns the updated item, or null when it
   * wasn't uploading (already completed, or aborted).
   */
  async markReady(id: ObjectId): Promise<ItemDoc | null> {
    return (await this.collection()).findOneAndUpdate(
      { _id: id, uploadStatus: "uploading" },
      { $set: { uploadStatus: "ready", modifiedAt: this.now(), processing: { status: "pending", attempts: 0, updatedAt: this.now() } }, $unset: { upload: "", uploadActiveAt: "" } },
      { returnDocument: "after" },
    );
  }

  /**
   * Claims a file for a processing run: pending (or, for a retry, failed or stuck) → processing.
   * Returns the file, or null when there's nothing to do (already done, or another run has it).
   */
  async startProcessing(id: ObjectId, opts: { force?: boolean } = {}): Promise<ItemDoc | null> {
    const now = this.now();
    const claimable: Filter<ItemDoc>[] = [
      { "processing.status": "pending" },
      { processing: { $exists: false } },
      { "processing.status": "processing", "processing.startedAt": { $lt: new Date(now.getTime() - STUCK_PROCESSING_MS) } },
    ];
    if (opts.force) claimable.push({ "processing.status": { $in: ["failed", "done", "skipped"] } });
    return (await this.collection()).findOneAndUpdate(
      { _id: id, kind: "file", uploadStatus: "ready", $or: claimable },
      [
        {
          $set: {
            processing: {
              status: "processing",
              attempts: { $add: [{ $ifNull: ["$processing.attempts", 0] }, 1] },
              updatedAt: now,
              startedAt: now,
            },
          },
        },
      ],
      { returnDocument: "after" },
    );
  }

  /** Ends a processing run. Text and thumbnails are set only when given. */
  async finishProcessing(
    id: ObjectId,
    result: {
      status: "done" | "failed" | "skipped" | "pending";
      error?: string;
      extractedText?: string;
      textKey?: string;
      thumbs?: { small: string; large: string };
      ai?: AiStatus;
    },
  ): Promise<void> {
    const $set: Record<string, unknown> = {
      "processing.status": result.status,
      "processing.updatedAt": this.now(),
    };
    if (result.ai) $set["processing.ai"] = result.ai;
    const $unset: Record<string, ""> = { "processing.startedAt": "" };
    if (result.error) $set["processing.error"] = result.error;
    else $unset["processing.error"] = "";
    if (result.extractedText !== undefined) $set.extractedText = result.extractedText;
    if (result.textKey) $set.textKey = result.textKey;
    if (result.thumbs) $set.thumbs = result.thumbs;
    await (await this.collection()).updateOne({ _id: id }, { $set, $unset });
  }

  /** Marks a file to be processed again (retryProcessing). False when it's mid-run. */
  async requeueProcessing(id: ObjectId): Promise<boolean> {
    const now = this.now();
    const res = await (await this.collection()).updateOne(
      {
        _id: id,
        kind: "file",
        uploadStatus: "ready",
        $or: [
          { "processing.status": { $ne: "processing" } },
          { "processing.startedAt": { $lt: new Date(now.getTime() - STUCK_PROCESSING_MS) } },
        ],
      },
      { $set: { "processing.status": "pending", "processing.updatedAt": now }, $unset: { "processing.error": "", "processing.startedAt": "" } },
    );
    return res.matchedCount === 1;
  }

  /**
   * Finished files that should be in the queue but may not be: never processed (uploaded before
   * processing existed), pending for over an hour (the enqueue was lost), or stuck mid-run.
   */
  async filesToQueue(now: Date, limit: number): Promise<ItemDoc[]> {
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    return (await this.collection())
      .find(
        {
          kind: "file",
          uploadStatus: "ready",
          $or: [
            { processing: { $exists: false } },
            { "processing.status": "pending", "processing.updatedAt": { $lt: hourAgo } },
            { "processing.status": "processing", "processing.startedAt": { $lt: new Date(now.getTime() - STUCK_PROCESSING_MS) } },
          ],
        },
        { projection: { _id: 1 } },
      )
      .limit(limit)
      .toArray();
  }

  /**
   * Writes an AI description and tags, marked as AI (R49, R50), only where the user hasn't set them:
   * a description the user wrote is kept, and once the user has set any tags, AI adds none. Each
   * check is part of its update, so a user's edit made meanwhile always wins.
   */
  async applyAiMetadata(id: ObjectId, ai: { description?: string; tags?: string[] }): Promise<void> {
    const items = await this.collection();
    if (ai.description) {
      await items.updateOne(
        { _id: id, "description.source": { $ne: "user" } },
        { $set: { description: { value: ai.description, source: "ai" } } },
      );
    }
    if (ai.tags?.length) {
      await items.updateOne(
        { _id: id, tags: { $not: { $elemMatch: { source: "user" } } } },
        { $set: { tags: ai.tags.map((name) => ({ name, source: "ai" as const })) } },
      );
    }
  }

  /** Sets or clears an item's own "Don't read contents" (R56). Call syncPrivacy after. */
  async setSkipContents(id: ObjectId, skip: boolean, userId: string): Promise<void> {
    await (await this.collection()).updateOne(
      { _id: id },
      skip ? { $set: { skipContents: true, lastEditorId: userId } } : { $unset: { skipContents: "" }, $set: { lastEditorId: userId } },
    );
  }

  /**
   * Works out contentsPrivate again for an item and everything inside it (after its setting
   * changed, or it moved or came back from the trash), then returns what needs doing: private
   * files whose contents were read (to clear), and files no longer private that were left unread
   * because they were (to read now).
   */
  async syncPrivacy(rootId: ObjectId): Promise<{ toClear: ItemDoc[]; toRead: ItemDoc[] }> {
    const items = await this.collection();
    const root = await items.findOne({ _id: rootId });
    if (!root) return { toClear: [], toRead: [] };
    const subtree: Filter<ItemDoc> = { $or: [{ _id: root._id }, { "ancestors._id": root._id }] };
    const fromAbove = root.ancestors.length > 0 && (await items.countDocuments({ _id: { $in: root.ancestors.map((a) => a._id) }, skipContents: true }, { limit: 1 })) > 0;
    if (fromAbove || root.skipContents) {
      await items.updateMany(subtree, { $set: { contentsPrivate: true } });
    } else {
      const set = await items.find({ "ancestors._id": root._id, kind: "folder", skipContents: true }, { projection: { _id: 1 } }).toArray();
      const priv: Filter<ItemDoc> = { $or: [{ skipContents: true }, { "ancestors._id": { $in: set.map((f) => f._id) } }] };
      await items.updateMany({ $and: [subtree, priv] }, { $set: { contentsPrivate: true } });
      await items.updateMany({ $and: [subtree, { $nor: [priv] }] }, { $unset: { contentsPrivate: "" } });
    }
    const files: Filter<ItemDoc> = { $and: [subtree, { kind: "file", uploadStatus: "ready" }] };
    const read: Filter<ItemDoc> = {
      $or: [{ textKey: { $exists: true } }, { extractedText: { $gt: "" } }, { "description.source": "ai" }, { "tags.source": "ai" }, { "processing.ai": { $in: ["done", "failed", "limit", "off", "none"] } }],
    };
    const projection = { _id: 1, textKey: 1 };
    const toClear = await items.find({ $and: [files, { contentsPrivate: true }, read] }, { projection }).toArray();
    const toRead = await items.find({ $and: [files, { contentsPrivate: { $exists: false } }, { "processing.ai": "private" }] }, { projection }).toArray();
    return { toClear, toRead };
  }

  /**
   * Forgets what was read from these files (R56): their text, AI description and AI tags. Details a
   * person entered stay. Returns nothing; the caller deletes the text objects.
   */
  async clearContents(ids: ObjectId[]): Promise<void> {
    if (!ids.length) return;
    const items = await this.collection();
    await items.updateMany(
      { _id: { $in: ids } },
      { $unset: { extractedText: "", textKey: "" }, $set: { "processing.ai": "private" }, $pull: { tags: { source: "ai" } } },
    );
    await items.updateMany({ _id: { $in: ids }, "description.source": "ai" }, { $unset: { description: "" } });
  }

  /** Marks files as waiting in the queue (the janitor's requeue). */
  async markPending(ids: ObjectId[]): Promise<void> {
    if (!ids.length) return;
    const now = this.now();
    await (await this.collection()).updateMany({ _id: { $in: ids } }, [
      {
        $set: {
          processing: { status: "pending", attempts: { $ifNull: ["$processing.attempts", 0] }, updatedAt: now },
        },
      },
    ]);
  }

  /** Removes an item that never finished uploading. False when it isn't (or is no longer) uploading. */
  async deleteUploading(id: ObjectId): Promise<boolean> {
    const res = await (await this.collection()).deleteOne({ _id: id, uploadStatus: "uploading" });
    return res.deletedCount === 1;
  }

  /**
   * One page of a folder's contents: folders first, then files, each in the requested order.
   * Keyset pagination, so pages stay stable as items are added. Hidden: trash, in-flight uploads.
   */
  async listFolder(input: {
    driveId: ObjectId;
    parentId: ObjectId | null;
    sort: SortSpec;
    cursor?: Cursor;
    limit: number;
  }): Promise<{ items: ItemDoc[]; next?: Cursor }> {
    const items = await this.collection();
    const phases: ItemDoc["kind"][] = input.cursor?.kind === "file" ? ["file"] : ["folder", "file"];
    const page: ItemDoc[] = [];
    for (const kind of phases) {
      const keys = keysFor(input.sort, kind);
      const filter: Filter<ItemDoc> = {
        driveId: input.driveId,
        parentId: input.parentId,
        trashed: false,
        kind,
        uploadStatus: { $ne: "uploading" },
        ...(input.cursor?.kind === kind ? afterCursor(keys, input.cursor.values) : {}),
      };
      const sort: Sort = Object.fromEntries(keys.map((k) => [k.field, k.dir]));
      const got = await items
        .find(filter)
        .sort(sort)
        .collation(NAME_COLLATION)
        .limit(input.limit + 1 - page.length)
        .toArray();
      page.push(...got);
      if (page.length > input.limit) break;
    }
    if (page.length <= input.limit) return { items: page };
    const shown = page.slice(0, input.limit);
    const last = shown[shown.length - 1]!;
    return { items: shown, next: { sort: input.sort, kind: last.kind, values: cursorValues(keysFor(input.sort, last.kind), last) } };
  }
}
