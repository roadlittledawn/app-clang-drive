import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DriveDoc } from "../drives/repository.js";
import type { ItemDoc } from "../items/repository.js";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";

const DRIVES = `{ drives { id kind } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SET = `mutation ($d: ID!, $u: ID!, $r: DriveRole) { setMember(driveId: $d, user: { userId: $u }, role: $r) { id } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id } }`;
const RECENT = `query ($byMe: Boolean, $after: String, $first: Int) { recent(byMe: $byMe, after: $after, first: $first) { nextCursor items { name path { name } } } }`;
const STORAGE = `{ storage { total allDrives database drives { name kind bytesUsed } } }`;

describe("home: Recent and storage (R36, R37, R39)", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  let c: Awaited<ReturnType<typeof testClient>>;
  let minute = 0;

  beforeAll(async () => {
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });
  beforeEach(async () => {
    db = await mongo.freshDb();
    c = await testClient(db);
    minute = 0;
    return () => c.close();
  });

  const items = () => db.collection<ItemDoc>("items");
  const personal = async (user: string) => ((await c.ok(user, DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id;
  const names = async (user: string, vars: Record<string, unknown> = {}) => ((await c.ok(user, RECENT, vars)).recent.items as { name: string }[]).map((i) => i.name);
  /** A file changed `minute` minutes after a fixed start, each newer than the last. */
  async function file(d: string, name: string, opts: { parent?: string; editor?: string; extra?: Partial<ItemDoc> } = {}): Promise<string> {
    const p = opts.parent ? await items().findOne({ _id: new ObjectId(opts.parent) }) : null;
    const ancestors = p ? [...p.ancestors, { _id: p._id, name: p.name }] : [];
    const _id = new ObjectId();
    const at = new Date(Date.UTC(2026, 11, 1, 0, minute++));
    await items().insertOne({
      _id,
      driveId: new ObjectId(d),
      kind: "file",
      name,
      parentId: p?._id ?? null,
      ancestors,
      pathText: "",
      uploaderId: opts.editor ?? "alice",
      uploaderName: "x",
      lastEditorId: opts.editor ?? "alice",
      createdAt: at,
      modifiedAt: at,
      size: 10,
      s3Key: `drives/${d}/${_id}`,
      uploadStatus: "ready",
      tags: [],
      trashed: false,
      ...opts.extra,
    });
    return _id.toHexString();
  }

  it("lists files from everywhere you can reach, newest first, and nothing else", async () => {
    const mine = await personal("alice");
    const bobs = await personal("bob");
    const family = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id as string;
    const other = (await c.ok("carol", CREATE_DRIVE, { n: "Carol's" })).createSharedDrive.id as string;

    await file(mine, "mine.pdf");
    await file(family, "family.pdf", { editor: "bob" });
    await file(bobs, "bob-private.pdf", { editor: "bob" });
    await file(other, "carol.pdf", { editor: "carol" });
    await file(mine, "trashed.pdf", { extra: { trashed: true } });
    await file(mine, "uploading.pdf", { extra: { uploadStatus: "uploading" } });
    await c.ok("alice", MKDIR, { d: mine, n: "A folder" });
    const sharedFolder = (await c.ok("carol", MKDIR, { d: other, n: "Shared" })).createFolder.id as string;
    await file(other, "inside-share.pdf", { parent: sharedFolder, editor: "carol" });
    await c.ok("carol", `mutation ($id: ID!) { share(itemId: $id, user: { userId: "alice" }, role: VIEWER) { role } }`, { id: sharedFolder });

    expect(await names("alice")).toEqual(["inside-share.pdf", "family.pdf", "mine.pdf"]);
    // Someone with only a share sees the path from the shared folder down.
    expect((await c.ok("alice", RECENT)).recent.items[0].path).toEqual([{ name: "Shared" }]);
    expect(await names("bob")).toEqual(["bob-private.pdf"]);

    // A share into a deleted drive reaches nothing until it's restored.
    await db.collection<DriveDoc>("drives").updateOne({ _id: new ObjectId(other) }, { $set: { deletedAt: new Date() } });
    expect(await names("alice")).toEqual(["family.pdf", "mine.pdf"]);
  });

  it("filters to what you last uploaded or changed, and pages", async () => {
    const mine = await personal("alice");
    const family = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id as string;
    await c.ok("bob", DRIVES);
    await c.ok("alice", SET, { d: family, u: "bob", r: "EDITOR" });
    for (const n of ["a", "b", "c"]) await file(mine, `${n}.pdf`);
    await file(family, "bobs.pdf", { editor: "bob" });

    expect(await names("alice", { byMe: true })).toEqual(["c.pdf", "b.pdf", "a.pdf"]);
    expect(await names("bob", { byMe: true })).toEqual(["bobs.pdf"]);

    const first = (await c.ok("alice", RECENT, { first: 2 })).recent;
    expect(first.items.map((i: { name: string }) => i.name)).toEqual(["bobs.pdf", "c.pdf"]);
    const second = (await c.ok("alice", RECENT, { first: 2, after: first.nextCursor })).recent;
    expect(second.items.map((i: { name: string }) => i.name)).toEqual(["b.pdf", "a.pdf"]);
    expect(second.nextCursor).toBeNull();
    expect(errorCode(await c.as("alice", RECENT, { first: 0 }))).toBe("BAD_USER_INPUT");
    expect(errorCode(await c.as("alice", RECENT, { after: "nope" }))).toBe("BAD_USER_INPUT");
  });

  it("puts a renamed file back at the top", async () => {
    const mine = await personal("alice");
    const old = await file(mine, "old.pdf");
    await file(mine, "new.pdf");
    await c.ok("alice", `mutation ($id: ID!) { renameItem(id: $id, name: "renamed.pdf") { id } }`, { id: old });
    expect(await names("alice")).toEqual(["renamed.pdf", "new.pdf"]);
  });

  it("shows storage per drive, with every drive's total for admins only", async () => {
    const mine = await personal("alice");
    const family = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id as string;
    await personal("bob");
    const set = (d: string, bytes: number) => db.collection<DriveDoc>("drives").updateOne({ _id: new ObjectId(d) }, { $set: { bytesUsed: bytes } });
    await set(mine, 100);
    await set(family, 250);
    await set(await personal("bob"), 1000);

    const storage = (await c.ok("alice", STORAGE)).storage;
    expect(storage).toMatchObject({
      total: 350,
      allDrives: null,
      database: null,
      drives: [
        { name: "My Files", kind: "PERSONAL", bytesUsed: 100 },
        { name: "Family", kind: "SHARED", bytesUsed: 250 },
      ],
    });

    const admin = (await c.as("alice", STORAGE, undefined, { admin: true })).data!.storage;
    expect(admin.allDrives).toBe(1350);
    expect(admin.database).toBeGreaterThan(0);
  });
});
