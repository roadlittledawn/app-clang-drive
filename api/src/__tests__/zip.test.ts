import { S3Client } from "@aws-sdk/client-s3";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ItemDoc } from "../items/repository.js";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";

const DRIVES = `{ drives { id kind } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id } }`;
const TRASH = `mutation ($ids: [ID!]!) { trashItems(ids: $ids) }`;
const LINK = `mutation ($id: ID!, $e: DateTime!) { createLink(itemId: $id, expiresAt: $e) { token } }`;
const CONTENTS = `query ($id: ID!) { item(id: $id) { contents { files bytes } } }`;
const ZIP = `query ($f: ID!, $a: String) { zipManifest(folderId: $f, after: $a) { folderName totalFiles totalBytes next entries { id path size url modifiedAt } } }`;

// Presigning is local math: no S3 is contacted, so no emulator is needed.
const storage = { s3: new S3Client({ region: "us-east-1", credentials: { accessKeyId: "test", secretAccessKey: "test" } }), bucket: "test-bucket" };

type Ref = { _id: ObjectId; name: string };
type Entry = { id: string; path: string; size: number; url: string };

describe("folder zip manifests (R21)", () => {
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
  const get = (url: string) => c.app.inject({ method: "GET", url, remoteAddress: "203.0.113.7" });

  const doc = (d: string, name: string, ancestors: Ref[], extra: Partial<ItemDoc> = {}): ItemDoc => {
    const _id = new ObjectId();
    return {
      _id,
      driveId: new ObjectId(d),
      kind: "file",
      name,
      parentId: ancestors.at(-1)?._id ?? null,
      ancestors,
      pathText: ancestors.map((a) => a.name).join(" / "),
      uploaderId: "alice",
      uploaderName: "Alice",
      lastEditorId: "alice",
      createdAt: new Date(),
      modifiedAt: new Date(),
      mimeType: "image/jpeg",
      size: 1000,
      s3Key: `drives/${d}/${_id}`,
      uploadStatus: "ready",
      tags: [],
      trashed: false,
      ...extra,
    };
  };
  const insert = async (...docs: ItemDoc[]) => {
    await db.collection<ItemDoc>("items").insertMany(docs);
    return docs.map((x) => x._id.toHexString());
  };

  /** Alice's My Files: Family / Photos (Beach.jpg, 1990s / Xmas.jpg), Family / Notes.txt, and Taxes / W2.pdf outside. */
  async function tree() {
    const d = await personal("alice");
    const family = await mkdir(d, "Family");
    const photos = await mkdir(d, "Photos", family);
    const nineties = await mkdir(d, "1990s", photos);
    const taxes = await mkdir(d, "Taxes");
    const fam = { _id: new ObjectId(family), name: "Family" };
    const pho = { _id: new ObjectId(photos), name: "Photos" };
    const [beach, xmas, notes] = (await insert(
      doc(d, "Beach.jpg", [fam, pho], { size: 2000 }),
      doc(d, "Xmas.jpg", [fam, pho, { _id: new ObjectId(nineties), name: "1990s" }], { size: 3000 }),
      doc(d, "Notes.txt", [fam], { size: 10, mimeType: "text/plain" }),
    )) as [string, string, string];
    await insert(
      doc(d, "W2.pdf", [{ _id: new ObjectId(taxes), name: "Taxes" }]),
      doc(d, "Half.mov", [fam], { uploadStatus: "uploading" }),
    );
    return { d, family, photos, nineties, taxes, beach, xmas, notes };
  }

  it("lists every ready file below the folder with its path in the zip and a 1-hour link", async () => {
    const t = await tree();
    const page = (await c.ok("alice", ZIP, { f: t.family })).zipManifest;
    expect(page).toMatchObject({ folderName: "Family", totalFiles: 3, totalBytes: 5010, next: null });
    const paths = Object.fromEntries((page.entries as Entry[]).map((e) => [e.id, e.path]));
    expect(paths).toEqual({ [t.beach]: "Family/Photos/Beach.jpg", [t.xmas]: "Family/Photos/1990s/Xmas.jpg", [t.notes]: "Family/Notes.txt" });
    const beach = (page.entries as Entry[]).find((e) => e.id === t.beach)!;
    expect(beach.size).toBe(2000);
    expect(beach.url).toContain(`drives/${t.d}/${t.beach}`);
    expect(beach.url).toContain("X-Amz-Expires=3600");

    // A subfolder's zip starts at that folder.
    const sub = (await c.ok("alice", ZIP, { f: t.photos })).zipManifest;
    expect((sub.entries as Entry[]).map((e) => e.path).sort()).toEqual(["Photos/1990s/Xmas.jpg", "Photos/Beach.jpg"]);
  });

  it("tells a folder's size and file count, at any depth, without the trash or unfinished uploads", async () => {
    const t = await tree();
    expect((await c.ok("alice", CONTENTS, { id: t.family })).item.contents).toEqual({ files: 3, bytes: 5010 });
    expect((await c.ok("alice", CONTENTS, { id: t.nineties })).item.contents).toEqual({ files: 1, bytes: 3000 });
    expect((await c.ok("alice", CONTENTS, { id: t.beach })).item.contents).toBeNull();
    await c.ok("alice", TRASH, { ids: [t.photos] });
    expect((await c.ok("alice", CONTENTS, { id: t.family })).item.contents).toEqual({ files: 1, bytes: 10 });
    const empty = await mkdir(t.d, "Empty");
    expect((await c.ok("alice", CONTENTS, { id: empty })).item.contents).toEqual({ files: 0, bytes: 0 });
  });

  it("leaves out trashed files and everything in trashed folders", async () => {
    const t = await tree();
    await c.ok("alice", TRASH, { ids: [t.nineties, t.notes] });
    const page = (await c.ok("alice", ZIP, { f: t.family })).zipManifest;
    expect((page.entries as Entry[]).map((e) => e.path)).toEqual(["Family/Photos/Beach.jpg"]);
    expect(page).toMatchObject({ totalFiles: 1, totalBytes: 2000 });
  });

  it("pages through large folders, 100 files at a time, and signs a page again on request", async () => {
    const d = await personal("alice");
    const big = await mkdir(d, "Big");
    const ref = { _id: new ObjectId(big), name: "Big" };
    await insert(...Array.from({ length: 250 }, (_, i) => doc(d, `IMG_${i}.jpg`, [ref], { size: 1 })));

    const seen = new Set<string>();
    let after: string | null = null;
    let pages = 0;
    do {
      const page: { totalFiles: number; next: string | null; entries: Entry[] } = (await c.ok("alice", ZIP, { f: big, a: after })).zipManifest;
      expect(page.totalFiles).toBe(250);
      for (const e of page.entries) seen.add(e.id);
      if (pages === 1) {
        // Asking for the same page again gives the same files.
        const again = (await c.ok("alice", ZIP, { f: big, a: after })).zipManifest;
        expect((again.entries as Entry[]).map((e) => e.id)).toEqual(page.entries.map((e) => e.id));
      }
      after = page.next;
      pages++;
    } while (after);
    expect(pages).toBe(3);
    expect(seen.size).toBe(250);

    expect(errorCode(await c.as("alice", ZIP, { f: big, a: "nonsense" }))).toBe("BAD_USER_INPUT");
  });

  it("is only for folders the caller can see", async () => {
    const t = await tree();
    await c.ok("bob", DRIVES);
    expect(errorCode(await c.as("bob", ZIP, { f: t.family }))).toBe("NOT_FOUND");
    expect(errorCode(await c.as("alice", ZIP, { f: t.beach }))).toBe("BAD_USER_INPUT");
  });

  it("works through a public link, inside the linked folder only, with links that end with it", async () => {
    const t = await tree();
    const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
    const { token } = (await c.ok("alice", LINK, { id: t.photos, e: inMinutes(10) })).createLink;

    const res = await get(`/public/${token}/zipManifest`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const page = res.json();
    expect(page).toMatchObject({ folderName: "Photos", totalFiles: 2, totalBytes: 5000, next: null });
    expect((page.entries as Entry[]).map((e) => e.path).sort()).toEqual(["Photos/1990s/Xmas.jpg", "Photos/Beach.jpg"]);
    // Signed for the link's remaining 10 minutes, not an hour.
    const expires = Number(new URL(page.entries[0].url).searchParams.get("X-Amz-Expires"));
    expect(expires).toBeGreaterThan(500);
    expect(expires).toBeLessThanOrEqual(600);

    const sub = (await get(`/public/${token}/zipManifest?folderId=${t.nineties}`)).json();
    expect((sub.entries as Entry[]).map((e) => e.path)).toEqual(["1990s/Xmas.jpg"]);
    for (const url of [`/public/${token}/zipManifest?folderId=${t.family}`, `/public/${token}/zipManifest?folderId=${t.taxes}`, `/public/${token}/zipManifest?folderId=${t.beach}`]) {
      expect((await get(url)).statusCode, url).toBe(404);
    }
    expect((await get(`/public/${token}/zipManifest?after=nonsense`)).statusCode).toBe(400);
  });
});
