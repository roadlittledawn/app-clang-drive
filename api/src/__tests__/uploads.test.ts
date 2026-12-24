import { CompleteMultipartUploadCommand, HeadObjectCommand, ListPartsCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DriveDoc } from "../drives/repository.js";
import { PART_SIZE, SINGLE_PUT_MAX } from "../files/resolvers.js";
import type { ItemDoc } from "../items/repository.js";
import { errorCode, testClient, type GqlResult } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";
import { hasEmulator, testBucket } from "../test/s3.js";

const DRIVES = `{ drives { id kind } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SET = `mutation ($d: ID!, $u: ID!, $r: DriveRole) { setMember(driveId: $d, user: { userId: $u }, role: $r) { id } }`;
const MKDIR = `mutation ($d: ID!, $n: String!) { createFolder(driveId: $d, name: $n) { id } }`;
const LIST = `query ($d: ID!, $f: ID) { folder(driveId: $d, id: $f) { items { id name } } }`;
const BEGIN = `mutation ($i: BeginUploadInput!) {
  beginUpload(input: $i) { item { id name size mimeType ext category parentId } method url contentType partSize partCount expiresAt }
}`;
const SIGN = `mutation ($id: ID!, $n: [Int!]!) { signParts(itemId: $id, partNumbers: $n) { partNumber url } }`;
const COMPLETE = `mutation ($id: ID!, $p: [PartInput!]) { completeUpload(itemId: $id, parts: $p) { id name size } }`;
const ABORT = `mutation ($id: ID!) { abortUpload(itemId: $id) }`;

const reason = (r: GqlResult) => r.errors?.[0]?.extensions?.reason;

describe.skipIf(!hasEmulator)("uploads (R15, R17, N5) against the AWS Emulator", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  let s3: S3Client;
  let bucket: string;
  let c: Awaited<ReturnType<typeof testClient>>;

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
    c = await testClient(db, { s3, bucket });
    return async () => {
      await c.close();
      await storage.remove();
    };
  });

  const personal = async (user: string) =>
    ((await c.ok(user, DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id;
  /** A shared drive of Alice's, once Bob has signed in (so he can be added). */
  const familyWithBob = async () => {
    await c.ok("bob", DRIVES);
    return (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id as string;
  };
  const begin = (user: string, i: Record<string, unknown>) => c.as(user, BEGIN, { i });
  const names = async (user: string, d: string, f?: string) =>
    ((await c.ok(user, LIST, { d, f })).folder.items as { name: string }[]).map((i) => i.name);
  const itemDoc = (id: string) => db.collection<ItemDoc>("items").findOne({ _id: new ObjectId(id) });
  const bytesUsed = async (d: string) => (await db.collection<DriveDoc>("drives").findOne({ _id: new ObjectId(d) }))!.bytesUsed;
  const objectSize = async (key: string) => {
    try {
      return (await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))).ContentLength;
    } catch {
      return undefined;
    }
  };
  const put = (url: string, body: Uint8Array | string, contentType?: string) =>
    fetch(url, { method: "PUT", body, headers: contentType ? { "content-type": contentType } : {} });

  /** Begins a multipart upload of `size` bytes and PUTs every part; returns the parts to complete with. */
  async function uploadParts(user: string, d: string, name: string, size: number) {
    const t = (await begin(user, { driveId: d, name, size })).data!.beginUpload;
    const numbers = Array.from({ length: t.partCount }, (_, i) => i + 1);
    const urls = (await c.ok(user, SIGN, { id: t.item.id, n: numbers })).signParts as { partNumber: number; url: string }[];
    const parts = [];
    for (const { partNumber, url } of urls) {
      const len = Math.min(t.partSize, size - (partNumber - 1) * t.partSize);
      const res = await put(url, new Uint8Array(len).fill(partNumber));
      expect(res.status).toBe(200);
      parts.push({ partNumber, etag: res.headers.get("etag")! });
    }
    return { t, parts };
  }

  describe("single upload", () => {
    it("stays hidden until S3 confirms it, then appears and counts toward the drive's storage", async () => {
      const d = await personal("alice");
      const r = await begin("alice", { driveId: d, name: "Will.pdf", size: 11, mimeType: "application/pdf" });
      const t = r.data!.beginUpload;
      expect(t).toMatchObject({
        method: "SINGLE",
        contentType: "application/pdf",
        partSize: null,
        partCount: null,
        item: { name: "Will.pdf", size: 11, ext: "pdf", category: "pdf", parentId: null },
      });
      expect(new Date(t.expiresAt).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
      expect(await names("alice", d)).toEqual([]);

      expect((await put(t.url, "hello world", t.contentType)).status).toBe(200);
      const done = (await c.ok("alice", COMPLETE, { id: t.item.id })).completeUpload;
      expect(done).toEqual({ id: t.item.id, name: "Will.pdf", size: 11 });
      expect(await names("alice", d)).toEqual(["Will.pdf"]);
      const doc = (await itemDoc(t.item.id))!;
      expect(doc.uploadStatus).toBe("ready");
      expect(doc.s3Key).toBe(`drives/${d}/${t.item.id}`);
      expect(await objectSize(doc.s3Key!)).toBe(11);
      expect(await bytesUsed(d)).toBe(11);

      // Repeating (say, after a lost response) returns the file without counting it twice.
      expect((await c.ok("alice", COMPLETE, { id: t.item.id })).completeUpload.id).toBe(t.item.id);
      expect(await bytesUsed(d)).toBe(11);
    });

    it("uploads into a folder and accepts an empty file", async () => {
      const d = await personal("alice");
      const f = (await c.ok("alice", MKDIR, { d, n: "Docs" })).createFolder.id;
      const t = (await begin("alice", { driveId: d, parentId: f, name: "empty.txt", size: 0 })).data!.beginUpload;
      expect(t.item.parentId).toBe(f);
      expect((await put(t.url, "")).status).toBe(200);
      await c.ok("alice", COMPLETE, { id: t.item.id });
      expect(await names("alice", d, f)).toEqual(["empty.txt"]);
    });

    it("numbers a name that's taken, ignoring case", async () => {
      const d = await personal("alice");
      await c.ok("alice", MKDIR, { d, n: "photo.jpg" });
      const got = [];
      for (const name of ["photo.jpg", "PHOTO.jpg", "photo.jpg"]) got.push((await begin("alice", { driveId: d, name, size: 1 })).data!.beginUpload.item.name);
      expect(got).toEqual(["photo (1).jpg", "PHOTO (2).jpg", "photo (3).jpg"]);
    });

    it("cleans up the MIME type and derives the category", async () => {
      const d = await personal("alice");
      const t = (await begin("alice", { driveId: d, name: "Budget.XLSX", size: 1, mimeType: "nonsense" })).data!.beginUpload;
      expect(t.item).toMatchObject({ mimeType: "application/octet-stream", ext: "xlsx", category: "spreadsheet" });
      expect(t.contentType).toBe("application/octet-stream");
    });
  });

  describe("multipart upload", () => {
    const size = SINGLE_PUT_MAX + PART_SIZE + 1234; // just over the threshold: 6 parts, the last small

    it("signs parts in batches and assembles them in order, whatever order they're sent in", async () => {
      const d = await personal("alice");
      const { t, parts } = await uploadParts("alice", d, "video.mov", size);
      expect(t).toMatchObject({ method: "MULTIPART", url: null, partSize: PART_SIZE, partCount: 6, item: { category: "video" } });
      expect(await names("alice", d)).toEqual([]);
      const done = (await c.ok("alice", COMPLETE, { id: t.item.id, p: [...parts].reverse() })).completeUpload;
      expect(done.size).toBe(size);
      const doc = (await itemDoc(t.item.id))!;
      expect(doc.upload).toBeUndefined();
      expect(await objectSize(doc.s3Key!)).toBe(size);
      expect(await bytesUsed(d)).toBe(size);
      expect(await names("alice", d)).toEqual(["video.mov"]);
    });

    it("rejects missing parts and bad ETags, and keeps the upload open for a retry", async () => {
      const d = await personal("alice");
      const { t, parts } = await uploadParts("alice", d, "big.bin", size);

      const missing = await c.as("alice", COMPLETE, { id: t.item.id, p: parts.slice(1) });
      expect([errorCode(missing), reason(missing)]).toEqual(["BAD_USER_INPUT", "UPLOAD_INCOMPLETE"]);

      const bad = parts.map((p, i) => (i === 2 ? { ...p, etag: '"0123456789abcdef0123456789abcdef"' } : p));
      const wrong = await c.as("alice", COMPLETE, { id: t.item.id, p: bad });
      expect([errorCode(wrong), reason(wrong)]).toEqual(["CONFLICT", "UPLOAD_INCOMPLETE"]);
      expect((await itemDoc(t.item.id))!.uploadStatus).toBe("uploading");

      expect((await c.ok("alice", COMPLETE, { id: t.item.id, p: parts })).completeUpload.size).toBe(size);
    });

    it("finishes on retry when S3 assembled the parts but the file wasn't marked ready", async () => {
      const d = await personal("alice");
      const { t, parts } = await uploadParts("alice", d, "big.bin", size);
      const doc = (await itemDoc(t.item.id))!;
      // As if the API crashed right after S3 completed the upload.
      await s3.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: doc.s3Key!,
          UploadId: doc.upload!.uploadId,
          MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
        }),
      );
      expect((await c.ok("alice", COMPLETE, { id: t.item.id, p: parts })).completeUpload.size).toBe(size);
      expect(await bytesUsed(d)).toBe(size);
    });

    it("signs only part numbers that exist, at most 100 at a time", async () => {
      const d = await personal("alice");
      const t = (await begin("alice", { driveId: d, name: "big.bin", size })).data!.beginUpload;
      expect(errorCode(await c.as("alice", SIGN, { id: t.item.id, n: [0] }))).toBe("BAD_USER_INPUT");
      expect(errorCode(await c.as("alice", SIGN, { id: t.item.id, n: [7] }))).toBe("BAD_USER_INPUT");
      expect(errorCode(await c.as("alice", SIGN, { id: t.item.id, n: [] }))).toBe("BAD_USER_INPUT");
      expect((await c.ok("alice", SIGN, { id: t.item.id, n: [2, 2, 1] })).signParts.map((p: { partNumber: number }) => p.partNumber)).toEqual([2, 1]);
    });
  });

  describe("presigned URLs (N2)", () => {
    it("accept only the declared size, for that one object", async () => {
      const d = await personal("alice");
      const t = (await begin("alice", { driveId: d, name: "a.txt", size: 3, mimeType: "text/plain" })).data!.beginUpload;
      expect((await put(t.url, "abcdef", t.contentType)).status).toBe(403);
      expect((await put(t.url, "a", t.contentType)).status).toBe(403);
      const key = (await itemDoc(t.item.id))!.s3Key!;
      const elsewhere = t.url.replace(encodeURIComponent(key).replace(/%2F/g, "/"), `drives/${d}/someone-else`);
      expect(elsewhere).not.toBe(t.url);
      expect((await put(elsewhere, "abc", t.contentType)).status).toBe(403);
      expect(await objectSize(key)).toBeUndefined();
      expect((await put(t.url, "abc", t.contentType)).status).toBe(200);
    });
  });

  describe("verification (N5)", () => {
    it("refuses to complete before the bytes arrive, and the upload stays retryable", async () => {
      const d = await personal("alice");
      const t = (await begin("alice", { driveId: d, name: "a.txt", size: 3 })).data!.beginUpload;
      const r = await c.as("alice", COMPLETE, { id: t.item.id });
      expect([errorCode(r), reason(r)]).toEqual(["CONFLICT", "UPLOAD_INCOMPLETE"]);
      await put(t.url, "abc");
      expect((await c.ok("alice", COMPLETE, { id: t.item.id })).completeUpload.size).toBe(3);
    });

    it("rejects an object whose size differs from the declared size and discards it", async () => {
      const d = await personal("alice");
      const t = (await begin("alice", { driveId: d, name: "a.txt", size: 3 })).data!.beginUpload;
      const key = (await itemDoc(t.item.id))!.s3Key!;
      // The signed URL won't take the wrong size, so put it there directly.
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: "abcdef" }));
      const r = await c.as("alice", COMPLETE, { id: t.item.id });
      expect([errorCode(r), reason(r)]).toEqual(["CONFLICT", "SIZE_MISMATCH"]);
      expect(await itemDoc(t.item.id)).toBeNull();
      expect(await objectSize(key)).toBeUndefined();
      expect(await bytesUsed(d)).toBe(0);
    });
  });

  describe("abortUpload", () => {
    it("discards a multipart upload's parts and its item", async () => {
      const d = await personal("alice");
      const t = (await begin("alice", { driveId: d, name: "big.bin", size: SINGLE_PUT_MAX + 1 })).data!.beginUpload;
      const [{ url }] = (await c.ok("alice", SIGN, { id: t.item.id, n: [1] })).signParts;
      await put(url, new Uint8Array(PART_SIZE));
      const doc = (await itemDoc(t.item.id))!;

      expect((await c.ok("alice", ABORT, { id: t.item.id })).abortUpload).toBe(true);
      expect(await itemDoc(t.item.id)).toBeNull();
      await expect(s3.send(new ListPartsCommand({ Bucket: bucket, Key: doc.s3Key!, UploadId: doc.upload!.uploadId }))).rejects.toThrow();
      expect((await c.ok("alice", ABORT, { id: t.item.id })).abortUpload).toBe(false);
    });

    it("can't cancel a finished file", async () => {
      const d = await personal("alice");
      const t = (await begin("alice", { driveId: d, name: "a.txt", size: 1 })).data!.beginUpload;
      await put(t.url, "a");
      await c.ok("alice", COMPLETE, { id: t.item.id });
      expect((await c.ok("alice", ABORT, { id: t.item.id })).abortUpload).toBe(false);
      expect((await itemDoc(t.item.id))!.uploadStatus).toBe("ready");
    });
  });

  describe("access", () => {
    it("hides drives from strangers and keeps viewers from uploading", async () => {
      const shared = await familyWithBob();
      await c.ok("alice", SET, { d: shared, u: "bob", r: "VIEWER" });
      expect(errorCode(await begin("mallory", { driveId: shared, name: "x.txt", size: 1 }))).toBe("NOT_FOUND");
      expect(errorCode(await begin("bob", { driveId: shared, name: "x.txt", size: 1 }))).toBe("FORBIDDEN");
      await c.ok("alice", SET, { d: shared, u: "bob", r: "EDITOR" });
      expect((await begin("bob", { driveId: shared, name: "x.txt", size: 1 })).data!.beginUpload.method).toBe("SINGLE");
    });

    it("lets only the uploader continue, complete or cancel an upload", async () => {
      const shared = await familyWithBob();
      await c.ok("alice", SET, { d: shared, u: "bob", r: "EDITOR" });
      const t = (await begin("alice", { driveId: shared, name: "big.bin", size: SINGLE_PUT_MAX + 1 })).data!.beginUpload;
      expect(errorCode(await c.as("bob", SIGN, { id: t.item.id, n: [1] }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("bob", COMPLETE, { id: t.item.id }))).toBe("NOT_FOUND");
      expect((await c.ok("bob", ABORT, { id: t.item.id })).abortUpload).toBe(false);
      expect(await itemDoc(t.item.id)).not.toBeNull();
    });

    it("stops an upload when the uploader loses edit rights partway", async () => {
      const shared = await familyWithBob();
      await c.ok("alice", SET, { d: shared, u: "bob", r: "EDITOR" });
      const t = (await begin("bob", { driveId: shared, name: "a.txt", size: 1 })).data!.beginUpload;
      await put(t.url, "a");
      await c.ok("alice", SET, { d: shared, u: "bob", r: "VIEWER" });
      expect(errorCode(await c.as("bob", COMPLETE, { id: t.item.id }))).toBe("NOT_FOUND");
    });
  });

  describe("validation", () => {
    it("refuses files over 5 GB, odd sizes and names with slashes", async () => {
      const d = await personal("alice");
      const big = await begin("alice", { driveId: d, name: "huge.iso", size: 5 * 1024 ** 3 + 1 });
      expect([errorCode(big), reason(big)]).toEqual(["BAD_USER_INPUT", "TOO_LARGE"]);
      expect(errorCode(await begin("alice", { driveId: d, name: "a", size: -1 }))).toBe("BAD_USER_INPUT");
      expect(errorCode(await begin("alice", { driveId: d, name: "a", size: 1.5 }))).toBe("BAD_USER_INPUT");
      expect(errorCode(await begin("alice", { driveId: d, name: "a/b", size: 1 }))).toBe("BAD_USER_INPUT");
      expect((await begin("alice", { driveId: d, name: "max.iso", size: 5 * 1024 ** 3 })).data!.beginUpload.partCount).toBe(320);
    });
  });

  describe("names held by unfinished uploads", () => {
    const RENAME = `mutation ($id: ID!, $n: String!) { renameItem(id: $id, name: $n) { id name } }`;
    const MOVE = `mutation ($ids: [ID!]!, $d: ID!, $p: ID) { moveItems(ids: $ids, driveId: $d, parentId: $p) { id } }`;
    const MKDIR_AT = `mutation ($d: ID!, $n: String!) { createFolder(driveId: $d, name: $n) { id } }`;
    const idle = (id: string, hours: number) =>
      db.collection<ItemDoc>("items").updateOne({ _id: new ObjectId(id) }, { $set: { uploadActiveAt: new Date(Date.now() - hours * 3600_000) } });
    const startBig = async (d: string, name: string) => (await begin("alice", { driveId: d, name, size: SINGLE_PUT_MAX + 1 })).data!.beginUpload;

    it("says a name is held by an upload in progress, and frees it once the upload is idle over an hour", async () => {
      const d = await personal("alice");
      const t = await startBig(d, "Film.mp4");
      const other = (await begin("alice", { driveId: d, name: "Other.mp4", size: 1 })).data!.beginUpload;
      await put(other.url, "x");
      const otherId = (await c.ok("alice", COMPLETE, { id: other.item.id })).completeUpload.id as string;

      const held = await c.as("alice", RENAME, { id: otherId, n: "film.mp4" });
      expect(reason(held)).toBe("NAME_HELD_BY_UPLOAD");
      expect(held.errors![0]!.message).toContain("being uploaded right now");
      expect(reason(await c.as("alice", MKDIR_AT, { d, n: "Film.mp4" }))).toBe("NAME_HELD_BY_UPLOAD");

      const before = (await itemDoc(t.item.id))!;
      const parts = { Bucket: bucket, Key: before.s3Key!, UploadId: before.upload!.uploadId };
      await s3.send(new ListPartsCommand(parts)); // the multipart upload exists

      await idle(t.item.id, 2);
      expect((await c.ok("alice", RENAME, { id: otherId, n: "Film.mp4" })).renameItem.name).toBe("Film.mp4");
      expect(await itemDoc(t.item.id)).toBeNull();
      // Its multipart upload is gone from storage too.
      await expect(s3.send(new ListPartsCommand(parts))).rejects.toThrow();
    });

    it("keeps an upload that's asking for parts, and lets a move take an abandoned upload's name", async () => {
      const d = await personal("alice");
      const folder = (await c.ok("alice", MKDIR, { d, n: "Box" })).createFolder.id as string;
      const t = (await begin("alice", { driveId: d, parentId: folder, name: "Scan.pdf", size: SINGLE_PUT_MAX + 1 })).data!.beginUpload;
      await idle(t.item.id, 2);
      await c.ok("alice", SIGN, { id: t.item.id, n: [1] }); // a sign of life
      const loose = (await begin("alice", { driveId: d, name: "Scan.pdf", size: 1 })).data!.beginUpload;
      await put(loose.url, "x");
      await c.ok("alice", COMPLETE, { id: loose.item.id });
      expect(reason(await c.as("alice", MOVE, { ids: [loose.item.id], d, p: folder }))).toBe("NAME_HELD_BY_UPLOAD");

      await idle(t.item.id, 2);
      expect((await c.as("alice", MOVE, { ids: [loose.item.id], d, p: folder })).errors).toBeUndefined();
      expect(await names("alice", d, folder)).toEqual(["Scan.pdf"]);
    });

    it("gives a new upload an abandoned upload's name instead of numbering it", async () => {
      const d = await personal("alice");
      const live = await startBig(d, "Clip.mov");
      expect((await startBig(d, "Clip.mov")).item.name).toBe("Clip (1).mov");
      await idle(live.item.id, 2);
      expect((await startBig(d, "Clip.mov")).item.name).toBe("Clip.mov");
      expect(await itemDoc(live.item.id)).toBeNull();
    });
  });
});
