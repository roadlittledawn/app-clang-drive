import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DrivesRepository, type DriveDoc } from "../drives/repository.js";
import { FileStore } from "../files/store.js";
import { ItemsRepository, type ItemDoc } from "../items/repository.js";
import { LinksRepository, type LinkDoc } from "../links/repository.js";
import { SharesRepository, type ShareDoc } from "../shares/repository.js";
import { fakeS3 } from "../test/fake-s3.js";
import { startTestMongo } from "../test/mongo.js";
import { runJanitor } from "./run.js";

const DAY = 86_400_000;
const NOW = new Date("2027-02-03T11:00:00Z"); // a Wednesday
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe("janitor (R26, R9)", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  let s3: ReturnType<typeof fakeS3>;
  let deps: Parameters<typeof runJanitor>[0];

  beforeAll(async () => {
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });
  function setDeps(fake = fakeS3()) {
    s3 = fake;
    const provider = async () => db;
    deps = {
      items: new ItemsRepository(provider),
      drives: new DrivesRepository(provider),
      shares: new SharesRepository(provider),
      links: new LinksRepository(provider),
      files: new FileStore(fake.s3, "bucket"),
    };
  }
  beforeEach(async () => {
    db = await mongo.freshDb();
    setDeps();
  });

  const items = () => db.collection<ItemDoc>("items");
  const drives = () => db.collection<DriveDoc>("drives");
  const exists = async (id: ObjectId) => (await items().countDocuments({ _id: id })) === 1;

  async function drive(extra: Partial<DriveDoc> = {}): Promise<ObjectId> {
    const _id = new ObjectId();
    await drives().insertOne({ _id, kind: "shared", name: "D", members: [], bytesUsed: 0, createdBy: "alice", createdAt: ago(100 * DAY), ...extra });
    return _id;
  }
  async function item(driveId: ObjectId, extra: Partial<ItemDoc> = {}, parent?: ItemDoc): Promise<ItemDoc> {
    const _id = new ObjectId();
    const ancestors = parent ? [...parent.ancestors, { _id: parent._id, name: parent.name }] : [];
    const doc: ItemDoc = {
      _id,
      driveId,
      kind: "file",
      name: `f-${_id}`,
      parentId: parent?._id ?? null,
      ancestors,
      pathText: "",
      uploaderId: "alice",
      uploaderName: "Alice",
      lastEditorId: "alice",
      createdAt: ago(60 * DAY),
      modifiedAt: ago(60 * DAY),
      size: 10,
      s3Key: `drives/${driveId}/${_id}`,
      uploadStatus: "ready",
      tags: [],
      trashed: false,
      ...extra,
    };
    if (doc.kind === "folder") {
      delete doc.size;
      delete doc.s3Key;
      delete doc.uploadStatus;
    }
    await items().insertOne(doc);
    return doc;
  }
  const trashedAt = (when: Date, root: ObjectId, isRoot = false): Partial<ItemDoc> => ({
    trashed: true,
    trashedAt: when,
    trashedBy: "alice",
    trashRootId: root,
    ...(isRoot ? { trashRoot: true as const } : {}),
  });

  it("purges trash older than 30 days, with what's inside, and keeps newer trash", async () => {
    const d = await drive({ bytesUsed: 30 });
    const oldId = new ObjectId();
    const old = await item(d, { _id: oldId, kind: "folder", name: "Old", ...trashedAt(ago(31 * DAY), oldId, true) });
    const inside = await item(d, trashedAt(ago(31 * DAY), oldId), old);
    const recentId = new ObjectId();
    const recent = await item(d, { _id: recentId, ...trashedAt(ago(29 * DAY), recentId, true) });
    const live = await item(d);
    await db.collection<ShareDoc>("shares").insertOne({ _id: new ObjectId(), itemId: inside._id, driveId: d, granteeUserId: "bob", role: "viewer", createdBy: "alice", createdAt: NOW, updatedAt: NOW });

    const report = await runJanitor(deps, { now: NOW });
    expect(report).toMatchObject({ trashEntries: 1, trashItems: 2, drives: 0, staleUploads: 0, reconciledDrives: null, errors: [], stoppedEarly: false });
    expect(await exists(old._id)).toBe(false);
    expect(await exists(inside._id)).toBe(false);
    expect(await exists(recent._id)).toBe(true);
    expect(await exists(live._id)).toBe(true);
    expect(s3.deletedKeys()).toEqual([inside.s3Key]);
    expect(await db.collection<ShareDoc>("shares").countDocuments()).toBe(0);
    expect((await drives().findOne({ _id: d }))!.bytesUsed).toBe(20);
  });

  it("purges shared drives deleted more than 30 days ago, with everything in them", async () => {
    const gone = await drive({ deletedAt: ago(31 * DAY), deletedBy: "alice" });
    const kept = await drive({ deletedAt: ago(10 * DAY), deletedBy: "alice" });
    const folder = await item(gone, { kind: "folder", name: "F" });
    const a = await item(gone, {}, folder);
    const b = await item(kept);
    await db.collection<LinkDoc>("links").insertOne({ _id: new ObjectId(), itemId: folder._id, driveId: gone, tokenHash: "h", expiresAt: NOW, createdBy: "alice", createdAt: NOW });

    const report = await runJanitor(deps, { now: NOW });
    expect(report).toMatchObject({ drives: 1, driveItems: 2 });
    expect(await drives().countDocuments({ _id: gone })).toBe(0);
    expect(await exists(a._id)).toBe(false);
    expect(await db.collection<LinkDoc>("links").countDocuments()).toBe(0);
    expect(await drives().countDocuments({ _id: kept })).toBe(1);
    expect(await exists(b._id)).toBe(true);
  });

  it("removes uploads abandoned for over a day, aborting multipart uploads", async () => {
    const d = await drive();
    const stale = await item(d, { uploadStatus: "uploading", createdAt: ago(25 * 3600_000), upload: { uploadId: "u1", partSize: 16 } });
    const fresh = await item(d, { uploadStatus: "uploading", createdAt: ago(3600_000) });

    const report = await runJanitor(deps, { now: NOW });
    expect(report.staleUploads).toBe(1);
    expect(await exists(stale._id)).toBe(false);
    expect(await exists(fresh._id)).toBe(true);
    expect(s3.calls.find((c) => c.name === "AbortMultipartUploadCommand")?.input).toMatchObject({ UploadId: "u1" });
  });

  it("recomputes bytesUsed on Sundays (or when asked), counting finished files in the trash too", async () => {
    const d = await drive({ bytesUsed: 999 });
    const right = await drive({ bytesUsed: 10 });
    await item(d, { size: 100 });
    const t = new ObjectId();
    await item(d, { _id: t, size: 50, ...trashedAt(ago(DAY), t, true) });
    await item(d, { size: 70, uploadStatus: "uploading", createdAt: ago(60_000) });
    await item(right, { size: 10 });
    const empty = await drive({ bytesUsed: 5 });

    expect((await runJanitor(deps, { now: NOW })).reconciledDrives).toBeNull();
    const sunday = new Date("2027-02-07T11:00:00Z");
    const report = await runJanitor(deps, { now: sunday });
    expect(report).toMatchObject({ reconciledDrives: 2, bytesDrift: 999 - 150 + 5 });
    expect((await drives().findOne({ _id: d }))!.bytesUsed).toBe(150);
    expect((await drives().findOne({ _id: empty }))!.bytesUsed).toBe(0);
    expect((await drives().findOne({ _id: right }))!.bytesUsed).toBe(10);
  });

  it("counts without changing anything in a dry run", async () => {
    const d = await drive({ bytesUsed: 1 });
    const oldId = new ObjectId();
    const old = await item(d, { _id: oldId, ...trashedAt(ago(40 * DAY), oldId, true) });
    const gone = await drive({ deletedAt: ago(40 * DAY) });
    await item(gone);
    const stale = await item(d, { uploadStatus: "uploading", createdAt: ago(2 * DAY) });

    const report = await runJanitor(deps, { now: NOW, dryRun: true, reconcile: true });
    expect(report).toMatchObject({ dryRun: true, trashEntries: 1, trashItems: 1, drives: 1, driveItems: 1, staleUploads: 1, reconciledDrives: 2, errors: [] });
    expect(await exists(old._id)).toBe(true);
    expect(await exists(stale._id)).toBe(true);
    expect(await drives().countDocuments({ _id: gone })).toBe(1);
    expect((await drives().findOne({ _id: d }))!.bytesUsed).toBe(1);
    expect(s3.calls).toEqual([]);
  });

  it("records a failure and carries on, leaving the failed entry for the next run", async () => {
    setDeps(fakeS3({ failDeleteCall: 1 }));
    const d = await drive();
    const firstId = new ObjectId();
    const first = await item(d, { _id: firstId, ...trashedAt(ago(40 * DAY), firstId, true) });
    const secondId = new ObjectId();
    const second = await item(d, { _id: secondId, ...trashedAt(ago(35 * DAY), secondId, true) });

    const report = await runJanitor(deps, { now: NOW });
    expect(report.trashEntries).toBe(1);
    expect(report.errors).toEqual([{ what: `trash ${first._id}`, message: "S3 is down" }]);
    expect(await exists(first._id)).toBe(true);
    expect(await exists(second._id)).toBe(false);

    expect((await runJanitor(deps, { now: NOW })).trashEntries).toBe(1);
    expect(await exists(first._id)).toBe(false);
  });

  it("stops starting new work when the time limit is near", async () => {
    const d = await drive();
    const id = new ObjectId();
    const old = await item(d, { _id: id, ...trashedAt(ago(40 * DAY), id, true) });
    const report = await runJanitor(deps, { now: NOW, timeLeft: () => 30_000 });
    expect(report).toMatchObject({ stoppedEarly: true, trashEntries: 0 });
    expect(await exists(old._id)).toBe(true);
  });

  it("queues files that were never processed, lost their message, or got stuck, and purges what processing made", async () => {
    const queued: string[] = [];
    deps.queue = { enqueue: async (ids) => void queued.push(...ids) };
    const d = await drive();
    const never = await item(d);
    const lost = await item(d, { processing: { status: "pending", attempts: 0, updatedAt: ago(2 * 3600_000) } });
    const stuck = await item(d, { processing: { status: "processing", attempts: 1, updatedAt: ago(DAY), startedAt: ago(DAY) } });
    await item(d, { processing: { status: "pending", attempts: 0, updatedAt: new Date(NOW.getTime() - 60_000) } });
    await item(d, { processing: { status: "done", attempts: 1, updatedAt: ago(DAY) } });
    await item(d, { uploadStatus: "uploading" });

    expect((await runJanitor(deps, { now: NOW, dryRun: true })).requeued).toBe(3);
    expect(queued).toEqual([]);
    expect((await runJanitor(deps, { now: NOW })).requeued).toBe(3);
    expect(queued.sort()).toEqual([never, lost, stuck].map((i) => i._id.toHexString()).sort());
    expect((await items().findOne({ _id: never._id }))!.processing).toMatchObject({ status: "pending", attempts: 0 });
    expect((await items().findOne({ _id: stuck._id }))!.processing).toMatchObject({ status: "pending", attempts: 1 });

    // Trash purges take the text and thumbnails with the file.
    const id = new ObjectId();
    const purged = await item(d, { _id: id, ...trashedAt(ago(40 * DAY), id, true), textKey: `derived/text/${id}.txt`, thumbs: { small: "s.webp", large: "l.webp" } });
    await runJanitor(deps, { now: NOW });
    expect(s3.deletedKeys()).toEqual(expect.arrayContaining([purged.s3Key, `derived/text/${id}.txt`, "s.webp", "l.webp"]));
  });
});
