import { PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ItemDoc } from "../items/repository.js";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";
import { hasEmulator, testBucket } from "../test/s3.js";

const DRIVES = `{ drives { id kind } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SET = `mutation ($d: ID!, $u: ID!, $r: DriveRole) { setMember(driveId: $d, user: { userId: $u }, role: $r) { id } }`;
const MKDIR = `mutation ($d: ID!, $n: String!) { createFolder(driveId: $d, name: $n) { id } }`;
const URL_Q = `query ($id: ID!, $inline: Boolean) { downloadUrl(id: $id, inline: $inline) { url expiresAt inline contentType } }`;

describe.skipIf(!hasEmulator)("downloads and previews (R20, R22, N2) against the AWS Emulator", () => {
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

  /** A finished file in a shared drive Bob can view, with its bytes in the bucket. */
  async function fileIn(name: string, mimeType: string, body: string) {
    await c.ok("bob", DRIVES);
    const d = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id as string;
    await c.ok("alice", SET, { d, u: "bob", r: "VIEWER" });
    const _id = new ObjectId();
    const key = `drives/${d}/${_id}`;
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: mimeType }));
    await db.collection<ItemDoc>("items").insertOne({
      _id,
      driveId: new ObjectId(d),
      kind: "file",
      name,
      parentId: null,
      ancestors: [],
      pathText: "",
      uploaderId: "alice",
      uploaderName: "Alice",
      lastEditorId: "alice",
      createdAt: new Date(),
      modifiedAt: new Date(),
      mimeType,
      size: body.length,
      s3Key: key,
      uploadStatus: "ready",
      tags: [],
      trashed: false,
    });
    return { id: _id.toHexString(), d };
  }

  it("downloads a file as an attachment with its name, for anyone who can view it", async () => {
    const { id } = await fileIn("Résumé.txt", "text/plain", "hello");
    const link = (await c.ok("bob", URL_Q, { id })).downloadUrl;
    expect(link.inline).toBe(false);
    const expires = new Date(link.expiresAt).getTime() - Date.now();
    expect(expires).toBeGreaterThan(14 * 60_000);
    expect(expires).toBeLessThanOrEqual(15 * 60_000);
    const res = await fetch(link.url);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("hello");
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="Resume.txt"; filename*=UTF-8''R%C3%A9sum%C3%A9.txt`);
  });

  it("serves a preview inline in the safe type", async () => {
    const { id } = await fileIn("notes.md", "text/markdown", "# Hi");
    const link = (await c.ok("bob", URL_Q, { id, inline: true })).downloadUrl;
    expect(link).toMatchObject({ inline: true, contentType: "text/plain; charset=utf-8" });
    const res = await fetch(link.url);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/^inline; /);
  });

  it("never previews HTML: it downloads, as octet-stream", async () => {
    const { id } = await fileIn("page.html", "text/html", "<script>alert(1)</script>");
    const link = (await c.ok("bob", URL_Q, { id, inline: true })).downloadUrl;
    expect(link).toMatchObject({ inline: false, contentType: "application/octet-stream" });
    const res = await fetch(link.url);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; /);
  });

  it("hides files from outsiders, and folders download as zips instead", async () => {
    const { id, d } = await fileIn("a.txt", "text/plain", "x");
    expect(errorCode(await c.as("mallory", URL_Q, { id }))).toBe("NOT_FOUND");
    const folder = (await c.ok("alice", MKDIR, { d, n: "Letters" })).createFolder.id;
    expect(errorCode(await c.as("alice", URL_Q, { id: folder }))).toBe("BAD_USER_INPUT");
  });
});
