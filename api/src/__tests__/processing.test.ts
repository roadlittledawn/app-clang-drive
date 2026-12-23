import { PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FileStore } from "../files/store.js";
import { ItemsRepository, type ItemDoc } from "../items/repository.js";
import { processItem, type ProcessorDeps } from "../processor/process.js";
import { errorCode, testClient } from "../test/client.js";
import { docxWith, pdfWithText } from "../test/fixtures.js";
import { startTestMongo } from "../test/mongo.js";
import { hasEmulator, testBucket } from "../test/s3.js";

const DRIVES = `{ drives { id kind } }`;
const BEGIN = `mutation ($i: BeginUploadInput!) { beginUpload(input: $i) { item { id } url contentType } }`;
const COMPLETE = `mutation ($id: ID!) { completeUpload(itemId: $id) { id processing { status } } }`;
const ITEM = `query ($id: ID!) { item(id: $id) { id hasText thumbnailUrl large: thumbnailUrl(size: LARGE) processing { status error canRetry } } }`;
const RETRY = `mutation ($id: ID!) { retryProcessing(id: $id) { processing { status } } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SET = `mutation ($d: ID!, $u: ID!, $r: DriveRole) { setMember(driveId: $d, user: { userId: $u }, role: $r) { id } }`;

describe.skipIf(!hasEmulator)("processing (R47, R51) against the AWS Emulator", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  let s3: S3Client;
  let bucket: string;
  let c: Awaited<ReturnType<typeof testClient>>;
  let queued: string[];
  let deps: ProcessorDeps;

  beforeAll(async () => {
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });
  beforeEach(async () => {
    db = await mongo.freshDb();
    const storage = await testBucket();
    ({ s3, bucket } = storage);
    queued = [];
    c = await testClient(db, { s3, bucket }, { queue: { enqueue: async (ids) => void queued.push(...ids) } });
    deps = { items: new ItemsRepository(async () => db), files: new FileStore(s3, bucket) };
    return async () => {
      await c.close();
      await storage.remove();
    };
  });

  const personal = async (user: string) =>
    ((await c.ok(user, DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id;
  const doc = (id: string) => db.collection<ItemDoc>("items").findOne({ _id: new ObjectId(id) });

  /** Uploads a file the way the web app does, and returns its id. */
  async function upload(user: string, driveId: string, name: string, body: Uint8Array) {
    const t = (await c.ok(user, BEGIN, { i: { driveId, name, size: body.length } })).beginUpload;
    const res = await fetch(t.url, { method: "PUT", body, headers: { "content-type": t.contentType } });
    expect(res.status).toBe(200);
    const done = (await c.ok(user, COMPLETE, { id: t.item.id })).completeUpload;
    expect(done.processing).toEqual({ status: "PENDING" });
    return t.item.id as string;
  }

  it("queues a finished upload, then pulls a PDF's text for search", async () => {
    const d = await personal("alice");
    const id = await upload("alice", d, "Taxes.pdf", pdfWithText(["Schedule C for the bakery", "Parcel 18-221"]));
    expect(queued).toEqual([id]);

    expect(await processItem(deps, id)).toBe("done");
    const item = (await doc(id))!;
    expect(item.extractedText).toContain("Schedule C for the bakery");
    expect(item.processing).toMatchObject({ status: "done", attempts: 1 });
    expect(new TextDecoder().decode(await deps.files.getBytes(item.textKey!))).toContain("Parcel 18-221");
    expect((await c.ok("alice", ITEM, { id })).item).toMatchObject({
      hasText: true,
      thumbnailUrl: null,
      processing: { status: "DONE", error: null, canRetry: false },
    });

    // A duplicate message, or one for a file that's done, changes nothing.
    expect(await processItem(deps, id)).toBe("ignored");
    expect(await processItem(deps, "not-an-id")).toBe("ignored");
  });

  it("reads Word files and makes image thumbnails that can be fetched", async () => {
    const d = await personal("alice");
    const docx = await upload("alice", d, "Letter.docx", docxWith(["Dear Grandma, thanks for the quilt"]));
    expect(await processItem(deps, docx)).toBe("done");
    expect((await doc(docx))!.extractedText).toBe("Dear Grandma, thanks for the quilt");

    const png = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#284" } }).png().toBuffer();
    const photo = await upload("alice", d, "Garden.png", new Uint8Array(png));
    expect(await processItem(deps, photo)).toBe("done");
    const { item } = await c.ok("alice", ITEM, { id: photo });
    expect(item.hasText).toBe(false);
    const small = await fetch(item.thumbnailUrl);
    expect(small.headers.get("cache-control")).toBe("private, max-age=600");
    expect(await sharp(new Uint8Array(await small.arrayBuffer())).metadata()).toMatchObject({ format: "webp", width: 320, height: 180 });
    expect((await sharp(new Uint8Array(await (await fetch(item.large)).arrayBuffer())).metadata()).width).toBe(1280);
    // The same link for 10 minutes, so the browser caches it.
    expect((await c.ok("alice", ITEM, { id: photo })).item.thumbnailUrl).toBe(item.thumbnailUrl);
  });

  it("skips types it doesn't process, with a reason", async () => {
    const d = await personal("alice");
    const id = await upload("alice", d, "Recital.mov", new Uint8Array(100));
    expect(await processItem(deps, id)).toBe("skipped");
    expect((await c.ok("alice", ITEM, { id })).item.processing).toEqual({ status: "SKIPPED", error: "Video and audio aren't processed yet.", canRetry: false });
  });

  it("marks a damaged file failed at once, and an editor can retry it", async () => {
    const d = await personal("alice");
    const id = await upload("alice", d, "Broken.pdf", new TextEncoder().encode("%PDF-1.4 this is not really a pdf"));
    expect(await processItem(deps, id)).toBe("failed");
    expect((await c.ok("alice", ITEM, { id })).item.processing).toMatchObject({ status: "FAILED", error: expect.stringContaining("couldn't be read"), canRetry: true });

    // Fix the bytes behind it (as if S3 had served a bad read), then retry.
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: (await doc(id))!.s3Key!, Body: pdfWithText(["Recovered"]) }));
    expect((await c.ok("alice", RETRY, { id })).retryProcessing.processing).toEqual({ status: "PENDING" });
    expect(queued).toEqual([id, id]);
    expect(await processItem(deps, id)).toBe("done");
    expect((await doc(id))!.processing).toMatchObject({ status: "done", attempts: 2 });
    expect(errorCode(await c.as("alice", RETRY, { id }))).toBe("CONFLICT");
  });

  it("puts a file back in the queue on a passing error, and fails it on the last delivery", async () => {
    const d = await personal("alice");
    const id = await upload("alice", d, "Notes.txt", new TextEncoder().encode("hello"));
    const flaky: ProcessorDeps = { ...deps, files: Object.assign(Object.create(deps.files), { getBytes: async () => Promise.reject(new Error("S3 timeout")) }) };
    await expect(processItem(flaky, id, { receiveCount: 1 })).rejects.toThrow("S3 timeout");
    expect((await doc(id))!.processing).toMatchObject({ status: "pending", attempts: 1 });
    expect(await processItem(flaky, id, { receiveCount: 3 })).toBe("failed");
    expect((await doc(id))!.processing).toMatchObject({ status: "failed", attempts: 2, error: "Processing kept failing. Try again later." });
  });

  it("lets only editors retry", async () => {
    await c.ok("bob", DRIVES);
    const fam = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id;
    await c.ok("alice", SET, { d: fam, u: "bob", r: "VIEWER" });
    const id = await upload("alice", fam, "Broken.docx", new Uint8Array([1, 2, 3]));
    expect(await processItem(deps, id)).toBe("failed");
    expect(errorCode(await c.as("bob", RETRY, { id }))).toBe("FORBIDDEN");
  });
});
