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
  // Metadata (files and folders). Fields match childhood-archive's catalog (N9).
  tags: { name: string; source: MetadataSource }[];
  description?: { value: string; source: MetadataSource };
  people?: string[];
  place?: string;
  /** When it's from, as YYYY, YYYY-MM or YYYY-MM-DD (not when it was uploaded). */
  date?: string;
  // Trash.
  trashed: boolean;
  trashedAt?: Date;
  trashedBy?: string;
  trashRootId?: ObjectId;
}

export type MetadataSource = "user" | "ai";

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
      { key: { driveId: 1, parentId: 1, trashed: 1, kind: 1, name: 1 }, name: "listing", collation: NAME_COLLATION },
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
      // Recent (R36) and the janitor (trash older than 30 days).
      { key: { driveId: 1, trashed: 1, modifiedAt: -1 }, name: "recent" },
      { key: { trashed: 1, trashedAt: 1 }, name: "trash_age" },
    ]);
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
    if (item.kind === "folder") {
      // Each descendant's path is [..., item, ...below]: replace everything up to the item.
      const prefix = [...ancestors, { _id: item._id, name: item.name }];
      await items.updateMany({ "ancestors._id": item._id }, [
        {
          $set: {
            ancestors: {
              $concatArrays: [
                { $literal: prefix },
                { $slice: ["$ancestors", { $add: [{ $indexOfArray: ["$ancestors._id", item._id] }, 1] }, MAX_DEPTH + 1] },
              ],
            },
          },
        },
        { $set: { pathText: PATH_TEXT } },
      ]);
    }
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
        tags: [],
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

  async setMultipart(id: ObjectId, upload: { uploadId: string; partSize: number }): Promise<void> {
    await (await this.collection()).updateOne({ _id: id, uploadStatus: "uploading" }, { $set: { upload } });
  }

  /**
   * uploading → ready, once S3 has confirmed the bytes. Returns the updated item, or null when it
   * wasn't uploading (already completed, or aborted).
   */
  async markReady(id: ObjectId): Promise<ItemDoc | null> {
    return (await this.collection()).findOneAndUpdate(
      { _id: id, uploadStatus: "uploading" },
      { $set: { uploadStatus: "ready", modifiedAt: this.now() }, $unset: { upload: "" } },
      { returnDocument: "after" },
    );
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
