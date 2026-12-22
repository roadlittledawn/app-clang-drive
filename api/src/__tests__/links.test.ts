import { S3Client } from "@aws-sdk/client-s3";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ItemDoc } from "../items/repository.js";
import type { LinkDoc } from "../links/repository.js";
import { hashToken } from "../links/repository.js";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";

const DRIVES = `{ drives { id kind } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SET = `mutation ($d: ID!, $u: ID!, $r: DriveRole) { setMember(driveId: $d, user: { userId: $u }, role: $r) { id } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id } }`;
const CREATE = `mutation ($id: ID!, $e: DateTime!) { createLink(itemId: $id, expiresAt: $e) { token link { id expiresAt createdBy { id } } } }`;
const REVOKE = `mutation ($id: ID!) { revokeLink(id: $id) { id } }`;
const LINKS = `query ($id: ID!) { item(id: $id) { links { id } } }`;

// Presigning is local math: no S3 is contacted, so no emulator is needed.
const storage = { s3: new S3Client({ region: "us-east-1", credentials: { accessKeyId: "test", secretAccessKey: "test" } }), bucket: "test-bucket" };
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

describe("public links (R32–R34, N3)", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  let c: Awaited<ReturnType<typeof testClient>>;

  beforeAll(async () => {
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });
  beforeEach(async () => {
    db = await mongo.freshDb();
    c = await testClient(db, storage, { publicLimits: { requests: { max: 1000, windowSeconds: 60 } } });
    return () => c.close();
  });

  const personal = async (user: string) =>
    ((await c.ok(user, DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id;
  const mkdir = async (d: string, n: string, p?: string): Promise<string> => (await c.ok("alice", MKDIR, { d, p, n })).createFolder.id;
  const get = (url: string, ip = "203.0.113.7") => c.app.inject({ method: "GET", url, remoteAddress: ip });

  async function file(d: string, name: string, parent?: { id: string; ancestors: { _id: ObjectId; name: string }[] }) {
    const _id = new ObjectId();
    await db.collection<ItemDoc>("items").insertOne({
      _id,
      driveId: new ObjectId(d),
      kind: "file",
      name,
      parentId: parent ? new ObjectId(parent.id) : null,
      ancestors: parent?.ancestors ?? [],
      pathText: parent?.ancestors.map((a) => a.name).join(" / ") ?? "",
      uploaderId: "alice",
      uploaderName: "Alice",
      lastEditorId: "alice",
      createdAt: new Date(),
      modifiedAt: new Date(),
      mimeType: "image/jpeg",
      ext: "jpg",
      category: "image",
      size: 1234,
      s3Key: `drives/${d}/${_id}`,
      uploadStatus: "ready",
      tags: [],
      trashed: false,
    });
    return _id.toHexString();
  }

  /** Alice's My Files: Family / Photos (with Beach.jpg and 1990s / Xmas.jpg), plus Taxes. */
  async function tree() {
    const d = await personal("alice");
    const family = await mkdir(d, "Family");
    const photos = await mkdir(d, "Photos", family);
    const nineties = await mkdir(d, "1990s", photos);
    const taxes = await mkdir(d, "Taxes", family);
    const fam = { _id: new ObjectId(family), name: "Family" };
    const pho = { _id: new ObjectId(photos), name: "Photos" };
    const beach = await file(d, "Beach.jpg", { id: photos, ancestors: [fam, pho] });
    const xmas = await file(d, "Xmas.jpg", { id: nineties, ancestors: [fam, pho, { _id: new ObjectId(nineties), name: "1990s" }] });
    const w2 = await file(d, "W2.pdf", { id: taxes, ancestors: [fam, { _id: new ObjectId(taxes), name: "Taxes" }] });
    return { d, family, photos, nineties, taxes, beach, xmas, w2 };
  }

  const link = async (id: string, days = 7) => (await c.ok("alice", CREATE, { id, e: inDays(days) })).createLink as { token: string; link: { id: string } };

  it("lets anyone view and download a linked folder, without signing in (R32, R34)", async () => {
    const t = await tree();
    const { token, link: l } = await link(t.photos);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Only the hash is stored.
    const doc = await db.collection<LinkDoc>("links").findOne({ _id: new ObjectId(l.id) });
    expect(doc!.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(doc)).not.toContain(token);

    const meta = await get(`/public/${token}`);
    expect(meta.statusCode).toBe(200);
    expect(meta.headers["cache-control"]).toBe("no-store");
    expect(meta.json().item).toMatchObject({ id: t.photos, kind: "FOLDER", name: "Photos" });

    const root = (await get(`/public/${token}/list`)).json();
    expect(root.items.map((i: { name: string }) => i.name)).toEqual(["1990s", "Beach.jpg"]);
    expect(root.path).toEqual([]);
    const sub = (await get(`/public/${token}/list?folderId=${t.nineties}`)).json();
    expect(sub.items.map((i: { name: string }) => i.name)).toEqual(["Xmas.jpg"]);
    expect(sub.path).toEqual([{ id: t.photos, name: "Photos" }]);

    const url = (await get(`/public/${token}/url/${t.xmas}?inline=1`)).json();
    expect(url).toMatchObject({ inline: true, contentType: "image/jpeg" });
    expect(url.url).toContain(`drives/${t.d}/${t.xmas}`);
    const dl = await get(`/public/${token}/download/${t.beach}`);
    expect(dl.statusCode).toBe(302);
    expect(dl.headers.location).toContain("attachment");
  });

  it("links a single file", async () => {
    const t = await tree();
    const { token } = await link(t.beach);
    expect((await get(`/public/${token}`)).json().item).toMatchObject({ kind: "FILE", name: "Beach.jpg", size: 1234 });
    expect((await get(`/public/${token}/url/${t.beach}`)).statusCode).toBe(200);
    expect((await get(`/public/${token}/list`)).statusCode).toBe(404);
  });

  it("never reaches outside the linked folder", async () => {
    const t = await tree();
    const { token } = await link(t.photos);
    for (const url of [`/public/${token}/list?folderId=${t.family}`, `/public/${token}/list?folderId=${t.taxes}`, `/public/${token}/url/${t.w2}`, `/public/${token}/download/${t.w2}`, `/public/${token}/url/nonsense`]) {
      const res = await get(url);
      expect(res.statusCode, url).toBe(404);
      expect(res.json()).toEqual({ error: "not_found" });
    }
  });

  it("hides trashed items, and stops when the linked item is trashed", async () => {
    const t = await tree();
    const { token } = await link(t.photos);
    await db.collection<ItemDoc>("items").updateOne({ _id: new ObjectId(t.beach) }, { $set: { trashed: true } });
    expect((await get(`/public/${token}/list`)).json().items.map((i: { name: string }) => i.name)).toEqual(["1990s"]);
    expect((await get(`/public/${token}/url/${t.beach}`)).statusCode).toBe(404);
    await db.collection<ItemDoc>("items").updateOne({ _id: new ObjectId(t.photos) }, { $set: { trashed: true } });
    expect((await get(`/public/${token}`)).json()).toEqual({ error: "unavailable" });
  });

  it("shows unavailable once expired or revoked (R33, R34)", async () => {
    const t = await tree();
    const a = await link(t.photos);
    const b = await link(t.photos, 30);
    expect((await c.ok("alice", LINKS, { id: t.photos })).item.links).toHaveLength(2);
    await db.collection<LinkDoc>("links").updateOne({ _id: new ObjectId(a.link.id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await get(`/public/${a.token}`)).json()).toEqual({ error: "unavailable" });

    expect((await c.ok("alice", REVOKE, { id: b.link.id })).revokeLink).toEqual([]);
    const res = await get(`/public/${b.token}/list`);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "unavailable" });
    expect((await get(`/public/${"x".repeat(43)}`)).json()).toEqual({ error: "unavailable" });
    expect((await get(`/public/short`)).json()).toEqual({ error: "unavailable" });
  });

  it("is only for people who can share, with a required expiry up to a year (R32)", async () => {
    const t = await tree();
    await c.ok("bob", DRIVES);
    expect(errorCode(await c.as("bob", CREATE, { id: t.photos, e: inDays(7) }))).toBe("NOT_FOUND");
    const fam = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id;
    await c.ok("alice", SET, { d: fam, u: "bob", r: "EDITOR" });
    const letters = (await c.ok("alice", MKDIR, { d: fam, n: "Letters" })).createFolder.id;
    expect(errorCode(await c.as("bob", CREATE, { id: letters, e: inDays(7) }))).toBe("FORBIDDEN");
    expect((await c.ok("bob", LINKS, { id: letters })).item.links).toEqual([]);
    const l = await link(letters);
    expect(errorCode(await c.as("bob", REVOKE, { id: l.link.id }))).toBe("FORBIDDEN");
    expect(errorCode(await c.as("carol", REVOKE, { id: l.link.id }))).toBe("NOT_FOUND");

    expect(errorCode(await c.as("alice", CREATE, { id: t.photos, e: inDays(-1) }))).toBe("BAD_USER_INPUT");
    expect(errorCode(await c.as("alice", CREATE, { id: t.photos, e: inDays(400) }))).toBe("BAD_USER_INPUT");
    expect((await c.as("alice", `mutation ($id: ID!) { createLink(itemId: $id) { token } }`, { id: t.photos })).errors).toBeDefined();
  });

  it("rate-limits each address, and cuts off token guessing sooner (N3)", async () => {
    await c.close();
    c = await testClient(db, storage, { publicLimits: { requests: { max: 3, windowSeconds: 60 }, misses: { max: 2, windowSeconds: 600 } } });
    const t = await tree();
    const { token } = await link(t.photos);
    for (let i = 0; i < 3; i++) expect((await get(`/public/${token}`, "198.51.100.1")).statusCode).toBe(200);
    const limited = await get(`/public/${token}`, "198.51.100.1");
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect((await get(`/public/${token}`, "198.51.100.2")).statusCode).toBe(200);

    const guess = () => get(`/public/${"g".repeat(43)}`, "198.51.100.3");
    expect((await guess()).statusCode).toBe(404);
    expect((await guess()).statusCode).toBe(404);
    expect((await guess()).statusCode).toBe(429);
    // Blocked from real links too, until the window passes.
    expect((await get(`/public/${token}`, "198.51.100.3")).statusCode).toBe(429);
  });
});
