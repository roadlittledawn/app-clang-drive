import { MongoServerError, ObjectId, type Collection, type Db, type Filter, type Sort } from "mongodb";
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
  s3Key?: string;
  uploadStatus?: "uploading" | "ready";
  // Metadata (files and folders).
  tags: { name: string; source: "user" | "ai" }[];
  // Trash.
  trashed: boolean;
  trashedAt?: Date;
  trashedBy?: string;
  trashRootId?: ObjectId;
}

export const MAX_DEPTH = 100;

export class NameTakenError extends Error {}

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
