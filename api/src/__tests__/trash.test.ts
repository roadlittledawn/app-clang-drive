import { PutObjectCommand, HeadObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DriveDoc } from "../drives/repository.js";
import type { ItemDoc } from "../items/repository.js";
import type { LinkDoc } from "../links/repository.js";
import type { ShareDoc } from "../shares/repository.js";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";
import { hasEmulator, testBucket } from "../test/s3.js";

const DRIVES = `{ drives { id kind name } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SET = `mutation ($d: ID!, $u: ID!, $r: DriveRole) { setMember(driveId: $d, user: { userId: $u }, role: $r) { id } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id } }`;
const LIST = `query ($d: ID!, $id: ID) { folder(driveId: $d, id: $id) { items { name } } }`;
const ITEM = `query ($id: ID!) { item(id: $id) { name parentId path { name } } }`;
const TRASH = `mutation ($ids: [ID!]!) { trashItems(ids: $ids) }`;
const RESTORE = `mutation ($ids: [ID!]!) { restoreItems(ids: $ids) }`;
const PURGE = `mutation ($ids: [ID!]!) { deleteForever(ids: $ids) }`;
const TRASH_Q = `query ($d: ID!, $after: String, $first: Int) {
  trash(driveId: $d, after: $after, first: $first) { myRole nextCursor items { id name trashedAt purgesAt trashedBy { id } path { name } } }
}`;

type Call = { name: string; input: Record<string, unknown> };

/** An S3 client that records what it's asked and can fail the nth DeleteObjects call. */
function fakeS3(opts: { failDeleteCall?: number; reportErrors?: boolean } = {}) {
  const calls: Call[] = [];
  let deletes = 0;
  const s3 = {
    send: async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
      calls.push({ name: cmd.constructor.name, input: cmd.input });
      if (cmd.constructor.name === "DeleteObjectsCommand") {
        deletes++;
        if (deletes === opts.failDeleteCall) throw new Error("S3 is down");
        if (opts.reportErrors) return { Errors: [{ Key: "x", Code: "InternalError" }] };
      }
      return {};
    },
  };
  const deletedKeys = () =>
    calls.filter((c) => c.name === "DeleteObjectsCommand").flatMap((c) => (c.input.Delete as { Objects: { Key: string }[] }).Objects.map((o) => o.Key));
  return { s3: s3 as unknown as S3Client, calls, deletedKeys };
}

describe("trash, restore and permanent delete (R9, R24, R25, R27)", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  let s3: ReturnType<typeof fakeS3>;
  let c: Awaited<ReturnType<typeof testClient>>;

  beforeAll(async () => {
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });
  async function client(fake = fakeS3()) {
    s3 = fake;
    c = await testClient(db, { s3: fake.s3, bucket: "test-bucket" });
  }
  beforeEach(async () => {
    db = await mongo.freshDb();
    await client();
    return () => c.close();
  });

  const items = () => db.collection<ItemDoc>("items");
  const doc = async (id: string) => items().findOne({ _id: new ObjectId(id) });
  const personal = async (user: string) => ((await c.ok(user, DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id;
  const mkdir = async (user: string, d: string, n: string, p?: string): Promise<string> => (await c.ok(user, MKDIR, { d, p, n })).createFolder.id;
  const names = async (user: string, d: string, id?: string) => ((await c.ok(user, LIST, { d, id })).folder.items as { name: string }[]).map((i) => i.name);
  const trashNames = async (user: string, d: string) => ((await c.ok(user, TRASH_Q, { d })).trash.items as { name: string }[]).map((i) => i.name);
  async function file(user: string, d: string, name: string, parent?: string, extra: Partial<ItemDoc> = {}): Promise<string> {
    const p = parent ? await doc(parent) : null;
    const ancestors = p ? [...p.ancestors, { _id: p._id, name: p.name }] : [];
    const _id = new ObjectId();
    await items().insertOne({
      _id,
      driveId: new ObjectId(d),
      kind: "file",
      name,
      parentId: p?._id ?? null,
      ancestors,
      pathText: ancestors.map((a) => a.name).join(" / "),
      uploaderId: user,
      uploaderName: user,
      lastEditorId: user,
      createdAt: new Date(0),
      modifiedAt: new Date(0),
      mimeType: "application/pdf",
      ext: "pdf",
      category: "pdf",
      size: 10,
      s3Key: `drives/${d}/${_id}`,
      uploadStatus: "ready",
      tags: [],
      trashed: false,
      ...extra,
    });
    return _id.toHexString();
  }
  const sharedDrive = async (members: Record<string, string>) => {
    const d = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id as string;
    for (const [u, r] of Object.entries(members)) {
      await c.ok(u, DRIVES);
      await c.ok("alice", SET, { d, u, r });
    }
    return d;
  };

  it("trashes a folder with everything in it, as one Trash entry", async () => {
    const d = await personal("alice");
    const trip = await mkdir("alice", d, "Trip");
    const day = await mkdir("alice", d, "Day 1", trip);
    const photo = await file("alice", d, "beach.jpg", day);
    await file("alice", d, "keep.pdf");

    expect((await c.ok("alice", TRASH, { ids: [trip, photo] })).trashItems).toBe(1);
    expect(await names("alice", d)).toEqual(["keep.pdf"]);
    expect(errorCode(await c.as("alice", ITEM, { id: photo }))).toBe("NOT_FOUND");
    for (const id of [trip, day, photo]) {
      expect(await doc(id)).toMatchObject({ trashed: true, trashedBy: "alice", trashRootId: new ObjectId(trip) });
    }
    expect((await doc(trip))!.trashRoot).toBe(true);
    expect((await doc(day))!.trashRoot).toBeUndefined();

    const page = (await c.ok("alice", TRASH_Q, { d })).trash;
    expect(page.myRole).toBe("OWNER");
    expect(page.items).toHaveLength(1);
    const [entry] = page.items;
    expect(entry).toMatchObject({ id: trip, name: "Trip", trashedBy: { id: "alice" }, path: [] });
    expect(new Date(entry.purgesAt).getTime() - new Date(entry.trashedAt).getTime()).toBe(30 * 24 * 3600 * 1000);

    // Already in the trash: not found, so it can't be trashed twice.
    expect(errorCode(await c.as("alice", TRASH, { ids: [trip] }))).toBe("NOT_FOUND");
  });

  it("pages the trash newest first", async () => {
    const d = await personal("alice");
    const ids = [];
    for (const n of ["a", "b", "c"]) {
      const id = await mkdir("alice", d, n);
      await c.ok("alice", TRASH, { ids: [id] });
      ids.push(id);
    }
    const first = (await c.ok("alice", TRASH_Q, { d, first: 2 })).trash;
    expect(first.items.map((i: { name: string }) => i.name)).toEqual(["c", "b"]);
    const second = (await c.ok("alice", TRASH_Q, { d, first: 2, after: first.nextCursor })).trash;
    expect(second.items.map((i: { name: string }) => i.name)).toEqual(["a"]);
    expect(second.nextCursor).toBeNull();
  });

  it("restores a folder with what went with it; something trashed on its own stays in the trash", async () => {
    const d = await personal("alice");
    const trip = await mkdir("alice", d, "Trip");
    const early = await file("alice", d, "early.pdf", trip);
    await file("alice", d, "late.pdf", trip);
    await c.ok("alice", TRASH, { ids: [early] });
    await c.ok("alice", TRASH, { ids: [trip] });
    expect(await trashNames("alice", d)).toEqual(["Trip", "early.pdf"]);

    expect((await c.ok("alice", RESTORE, { ids: [trip] })).restoreItems).toBe(1);
    expect(await names("alice", d, trip)).toEqual(["late.pdf"]);
    expect(await trashNames("alice", d)).toEqual(["early.pdf"]);
    const restored = (await doc(trip))!;
    expect(restored.trashed).toBe(false);
    expect(restored).not.toHaveProperty("trashRootId");
    expect(restored).not.toHaveProperty("trashRoot");

    // Its folder is back, so it goes back there.
    await c.ok("alice", RESTORE, { ids: [early] });
    expect(await names("alice", d, trip)).toEqual(["early.pdf", "late.pdf"]);
  });

  it("restores to the drive's top level when the folder it was in is gone, fixing the paths below", async () => {
    const d = await personal("alice");
    const a = await mkdir("alice", d, "A");
    const b = await mkdir("alice", d, "B", a);
    const deep = await file("alice", d, "deep.pdf", b);
    await c.ok("alice", TRASH, { ids: [b] });
    await c.ok("alice", TRASH, { ids: [a] });

    await c.ok("alice", RESTORE, { ids: [b] });
    expect((await c.ok("alice", ITEM, { id: b })).item).toMatchObject({ parentId: null, path: [] });
    expect((await c.ok("alice", ITEM, { id: deep })).item.path).toEqual([{ name: "B" }]);
    expect((await doc(deep))!.pathText).toBe("B");
    expect(await names("alice", d)).toEqual(["B"]);

    // Restoring both together: the outer folder comes back first, so the inner one returns to it.
    await c.ok("alice", TRASH, { ids: [b] });
    await c.ok("alice", RESTORE, { ids: [a] });
    await c.ok("alice", TRASH, { ids: [a] });
    const inner = await mkdir("alice", d, "Inner");
    const outer = await mkdir("alice", d, "Outer");
    await c.ok("alice", "mutation ($ids: [ID!]!, $d: ID!, $p: ID) { moveItems(ids: $ids, driveId: $d, parentId: $p) { id } }", { ids: [inner], d, p: outer });
    await c.ok("alice", TRASH, { ids: [inner] });
    await c.ok("alice", TRASH, { ids: [outer] });
    await c.ok("alice", RESTORE, { ids: [inner, outer] });
    expect((await c.ok("alice", ITEM, { id: inner })).item.path).toEqual([{ name: "Outer" }]);
  });

  it("gives a restored item a new name when its name is taken", async () => {
    const d = await personal("alice");
    const first = await file("alice", d, "Budget.xlsx");
    await c.ok("alice", TRASH, { ids: [first] });
    const second = await file("alice", d, "Budget.xlsx");
    await c.ok("alice", TRASH, { ids: [second] });
    await file("alice", d, "budget.xlsx");

    await c.ok("alice", RESTORE, { ids: [first] });
    await c.ok("alice", RESTORE, { ids: [second] });
    expect((await names("alice", d)).sort()).toEqual(["Budget (restored 2).xlsx", "Budget (restored).xlsx", "budget.xlsx"]);

    // A renamed folder's contents get its new name in their paths.
    const folder = await mkdir("alice", d, "Photos.2020");
    const inside = await file("alice", d, "x.pdf", folder);
    await c.ok("alice", TRASH, { ids: [folder] });
    await mkdir("alice", d, "Photos.2020");
    await c.ok("alice", RESTORE, { ids: [folder] });
    expect((await c.ok("alice", ITEM, { id: inside })).item.path).toEqual([{ name: "Photos.2020 (restored)" }]);
  });

  it("deletes forever: bytes, then shares and links, then documents, then the drive's byte count", async () => {
    const d = await sharedDrive({ bob: "VIEWER" });
    const trip = await mkdir("alice", d, "Trip");
    const one = await file("alice", d, "one.pdf", trip, { size: 100 });
    const two = await file("alice", d, "two.pdf", trip, { size: 250 });
    const uploading = await file("alice", d, "big.mov", trip, { size: 999, uploadStatus: "uploading", upload: { uploadId: "u1", partSize: 16 } });
    const other = await file("alice", d, "other.pdf", undefined, { size: 5 });
    await db.collection<DriveDoc>("drives").updateOne({ _id: new ObjectId(d) }, { $set: { bytesUsed: 355 } });
    await c.ok("alice", `mutation ($id: ID!) { share(itemId: $id, user: { userId: "bob" }, role: EDITOR) { role } }`, { id: one });
    await c.ok("alice", `mutation ($id: ID!, $e: DateTime!) { createLink(itemId: $id, expiresAt: $e) { token } }`, {
      id: trip,
      e: new Date(Date.now() + 86_400_000).toISOString(),
    });

    // Only what's in the trash can be deleted forever.
    expect(errorCode(await c.as("alice", PURGE, { ids: [trip] }))).toBe("NOT_FOUND");
    await c.ok("alice", TRASH, { ids: [trip] });
    expect((await c.ok("alice", PURGE, { ids: [trip] })).deleteForever).toBe(1);

    const keyOf = (id: string) => `drives/${d}/${id}`;
    expect(s3.deletedKeys().sort()).toEqual([one, two, uploading].map(keyOf).sort());
    expect(s3.calls.find((x) => x.name === "AbortMultipartUploadCommand")?.input).toMatchObject({ Key: keyOf(uploading), UploadId: "u1" });
    for (const id of [trip, one, two, uploading]) expect(await doc(id)).toBeNull();
    expect(await doc(other)).not.toBeNull();
    expect(await db.collection<ShareDoc>("shares").countDocuments()).toBe(0);
    expect(await db.collection<LinkDoc>("links").countDocuments()).toBe(0);
    // Unfinished uploads were never counted.
    expect((await db.collection<DriveDoc>("drives").findOne({ _id: new ObjectId(d) }))!.bytesUsed).toBe(5);
    expect(await trashNames("alice", d)).toEqual([]);
  });

  it("leaves a purge that fails partway resumable, never deleting documents before their bytes", async () => {
    await client(fakeS3({ failDeleteCall: 2 }));
    const d = await personal("alice");
    const big = await mkdir("alice", d, "Big");
    const folder = (await doc(big))!;
    const many: ItemDoc[] = Array.from({ length: 600 }, (_, i) => {
      const _id = new ObjectId();
      return {
        _id,
        driveId: new ObjectId(d),
        kind: "file",
        name: `f${i}.pdf`,
        parentId: folder._id,
        ancestors: [{ _id: folder._id, name: "Big" }],
        pathText: "Big",
        uploaderId: "alice",
        uploaderName: "alice",
        lastEditorId: "alice",
        createdAt: new Date(0),
        modifiedAt: new Date(0),
        size: 1,
        s3Key: `drives/${d}/${_id}`,
        uploadStatus: "ready",
        tags: [],
        trashed: false,
      };
    });
    await items().insertMany(many);
    await db.collection<DriveDoc>("drives").updateOne({ _id: new ObjectId(d) }, { $set: { bytesUsed: 600 } });
    await c.ok("alice", TRASH, { ids: [big] });

    const failed = await c.as("alice", PURGE, { ids: [big] });
    expect(failed.errors).toBeDefined();
    // The first batch (500) is gone with its bytes; the rest, and the folder, are still in the trash.
    const left = await items().find({ driveId: new ObjectId(d) }).toArray();
    expect(left).toHaveLength(101);
    expect(left.every((i) => i.trashed)).toBe(true);
    const deleted = new Set(s3.deletedKeys().slice(0, 500));
    expect(left.some((i) => i.s3Key && deleted.has(i.s3Key))).toBe(false);
    expect((await db.collection<DriveDoc>("drives").findOne({ _id: new ObjectId(d) }))!.bytesUsed).toBe(100);
    expect(await trashNames("alice", d)).toEqual(["Big"]);

    // Running it again finishes the job.
    expect((await c.ok("alice", PURGE, { ids: [big] })).deleteForever).toBe(1);
    expect(await items().countDocuments({ driveId: new ObjectId(d) })).toBe(0);
    expect((await db.collection<DriveDoc>("drives").findOne({ _id: new ObjectId(d) }))!.bytesUsed).toBe(0);
  });

  it("keeps the documents when S3 reports that some objects weren't deleted", async () => {
    await client(fakeS3({ reportErrors: true }));
    const d = await personal("alice");
    const f = await file("alice", d, "a.pdf");
    await c.ok("alice", TRASH, { ids: [f] });
    expect((await c.as("alice", PURGE, { ids: [f] })).errors).toBeDefined();
    expect(await doc(f)).not.toBeNull();
  });

  it("checks permissions: editors trash and restore, owners and managers delete forever", async () => {
    const d = await sharedDrive({ bob: "EDITOR", carol: "VIEWER" });
    const f = await file("alice", d, "a.pdf");
    expect(errorCode(await c.as("carol", TRASH, { ids: [f] }))).toBe("FORBIDDEN");
    expect(errorCode(await c.as("dave", TRASH, { ids: [f] }))).toBe("NOT_FOUND");
    expect(errorCode(await c.as("bob", TRASH, { ids: [f] }, { apiKey: true }))).toBe("FORBIDDEN");
    await c.ok("bob", TRASH, { ids: [f] });

    // Members see the trash; others don't.
    expect(await trashNames("carol", d)).toEqual(["a.pdf"]);
    expect((await c.ok("bob", TRASH_Q, { d })).trash.myRole).toBe("EDITOR");
    expect(errorCode(await c.as("dave", TRASH_Q, { d }))).toBe("NOT_FOUND");

    expect(errorCode(await c.as("carol", RESTORE, { ids: [f] }))).toBe("FORBIDDEN");
    expect(errorCode(await c.as("dave", RESTORE, { ids: [f] }))).toBe("NOT_FOUND");
    expect(errorCode(await c.as("bob", PURGE, { ids: [f] }))).toBe("FORBIDDEN");
    expect(errorCode(await c.as("alice", PURGE, { ids: [f] }, { apiKey: true }))).toBe("FORBIDDEN");
    await c.ok("bob", RESTORE, { ids: [f] });
    await c.ok("bob", TRASH, { ids: [f] });
    await c.ok("alice", PURGE, { ids: [f] });
    expect(await doc(f)).toBeNull();

    // A share gives at most editor: enough to trash and restore, never to delete forever.
    const mine = await personal("alice");
    const shared = await file("alice", mine, "shared.pdf");
    await c.ok("alice", `mutation ($id: ID!) { share(itemId: $id, user: { userId: "dave" }, role: EDITOR) { role } }`, { id: shared });
    await c.ok("dave", TRASH, { ids: [shared] });
    expect(errorCode(await c.as("dave", PURGE, { ids: [shared] }))).toBe("FORBIDDEN");
    await c.ok("dave", RESTORE, { ids: [shared] });
  });

  it("deletes a shared drive into its managers' trash and restores it", async () => {
    const d = await sharedDrive({ bob: "EDITOR" });
    const DELETE = `mutation ($id: ID!) { deleteDrive(id: $id) }`;
    const RESTORE_DRIVE = `mutation ($id: ID!) { restoreDrive(id: $id) { id name deletedAt } }`;
    const DELETED = `{ deletedDrives { id name deletedAt purgesAt } }`;
    const driveNames = async (u: string) => ((await c.ok(u, DRIVES)).drives as { name: string }[]).map((x) => x.name);

    expect(errorCode(await c.as("bob", DELETE, { id: d }))).toBe("FORBIDDEN");
    expect(errorCode(await c.as("alice", DELETE, { id: await personal("alice") }))).toBe("BAD_USER_INPUT");
    expect(errorCode(await c.as("alice", DELETE, { id: d }, { apiKey: true }))).toBe("FORBIDDEN");
    expect((await c.ok("alice", DELETE, { id: d })).deleteDrive).toBe(true);

    expect(await driveNames("alice")).toEqual(["My Files"]);
    expect(await driveNames("bob")).toEqual(["My Files"]);
    expect(errorCode(await c.as("alice", TRASH_Q, { d }))).toBe("NOT_FOUND");
    const [entry] = (await c.ok("alice", DELETED)).deletedDrives;
    expect(entry).toMatchObject({ id: d, name: "Family" });
    expect(new Date(entry.purgesAt).getTime() - new Date(entry.deletedAt).getTime()).toBe(30 * 24 * 3600 * 1000);
    expect((await c.ok("bob", DELETED)).deletedDrives).toEqual([]);

    expect(errorCode(await c.as("bob", RESTORE_DRIVE, { id: d }))).toBe("NOT_FOUND");
    expect((await c.ok("alice", RESTORE_DRIVE, { id: d })).restoreDrive).toEqual({ id: d, name: "Family", deletedAt: null });
    expect(await driveNames("bob")).toEqual(["My Files", "Family"]);
    expect(errorCode(await c.as("alice", RESTORE_DRIVE, { id: d }))).toBe("NOT_FOUND");
  });
});

describe.skipIf(!hasEmulator)("deleting forever against the AWS Emulator", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  beforeAll(async () => {
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });

  it("removes the stored object", async () => {
    const db = await mongo.freshDb();
    const storage = await testBucket();
    const c = await testClient(db, { s3: storage.s3, bucket: storage.bucket });
    try {
      const d = ((await c.ok("alice", DRIVES)).drives as { id: string }[])[0]!.id;
      const _id = new ObjectId();
      const Key = `drives/${d}/${_id}`;
      await storage.s3.send(new PutObjectCommand({ Bucket: storage.bucket, Key, Body: "hello" }));
      await db.collection<ItemDoc>("items").insertOne({
        _id,
        driveId: new ObjectId(d),
        kind: "file",
        name: "hello.txt",
        parentId: null,
        ancestors: [],
        pathText: "",
        uploaderId: "alice",
        uploaderName: "Alice",
        lastEditorId: "alice",
        createdAt: new Date(),
        modifiedAt: new Date(),
        size: 5,
        s3Key: Key,
        uploadStatus: "ready",
        tags: [],
        trashed: false,
      });
      await c.ok("alice", TRASH, { ids: [_id.toHexString()] });
      await c.ok("alice", PURGE, { ids: [_id.toHexString()] });
      await expect(storage.s3.send(new HeadObjectCommand({ Bucket: storage.bucket, Key }))).rejects.toThrow();
    } finally {
      await c.close();
      await storage.remove();
    }
  });
});
