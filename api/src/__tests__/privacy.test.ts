import type { S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FileStore } from "../files/store.js";
import { ItemsRepository, type ItemDoc } from "../items/repository.js";
import type { AiInput } from "../processor/ai.js";
import { processItem, type ProcessorDeps } from "../processor/process.js";
import { errorCode, testClient } from "../test/client.js";
import { pdfWithText } from "../test/fixtures.js";
import { startTestMongo } from "../test/mongo.js";
import { hasEmulator, testBucket } from "../test/s3.js";

const DRIVES = `{ drives { id kind } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id } }`;
const BEGIN = `mutation ($i: BeginUploadInput!) { beginUpload(input: $i) { item { id } url contentType } }`;
const COMPLETE = `mutation ($id: ID!) { completeUpload(itemId: $id) { id } }`;
const SKIP = `mutation ($id: ID!, $s: Boolean!) { setSkipContents(id: $id, skip: $s) { id skipContents contentsPrivate } }`;
const MOVE = `mutation ($ids: [ID!]!, $d: ID!, $p: ID) { moveItems(ids: $ids, driveId: $d, parentId: $p) { id } }`;
const ITEM = `query ($id: ID!) { item(id: $id) { skipContents contentsPrivate contentsPrivateFrom { name } hasText description { value source } tags { name source } processing { status ai } } }`;
const UPDATE = `mutation ($id: ID!, $i: MetadataInput!) { updateMetadata(id: $id, input: $i) { id } }`;

describe.skipIf(!hasEmulator)("Don't read contents (R56) and masking (R57)", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  let s3: S3Client;
  let c: Awaited<ReturnType<typeof testClient>>;
  let queued: string[];
  let deps: ProcessorDeps;
  let calls: AiInput[];

  beforeAll(async () => {
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });
  beforeEach(async () => {
    db = await mongo.freshDb();
    const storage = await testBucket();
    s3 = storage.s3;
    queued = [];
    calls = [];
    c = await testClient(db, { s3, bucket: storage.bucket }, { queue: { enqueue: async (ids) => void queued.push(...ids) } });
    deps = {
      items: new ItemsRepository(async () => db),
      files: new FileStore(s3, storage.bucket),
      ai: { describe: async (input) => (calls.push(input), { description: "A 2019 tax return for 123-45-6789.", tags: ["taxes"], text: "" }) },
      budget: { reserve: async () => true },
    };
    return async () => {
      await c.close();
      await storage.remove();
    };
  });

  const personal = async () => ((await c.ok("alice", DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id;
  const mkdir = async (d: string, n: string, p?: string): Promise<string> => (await c.ok("alice", MKDIR, { d, p, n })).createFolder.id;
  const doc = (id: string) => db.collection<ItemDoc>("items").findOne({ _id: new ObjectId(id) });
  const item = async (id: string) => (await c.ok("alice", ITEM, { id })).item;
  async function upload(driveId: string, parentId: string | undefined, name: string, body: Uint8Array) {
    const t = (await c.ok("alice", BEGIN, { i: { driveId, parentId, name, size: body.length } })).beginUpload;
    expect((await fetch(t.url, { method: "PUT", body, headers: { "content-type": t.contentType } })).status).toBe(200);
    await c.ok("alice", COMPLETE, { id: t.item.id });
    return t.item.id as string;
  }
  const returnPdf = () => pdfWithText(["Form 1040 for 2019", "Your SSN 123-45-6789"]);

  it("reads nothing from a file in a private folder, and sends nothing to AI", async () => {
    const d = await personal();
    const taxes = await mkdir(d, "Taxes");
    expect((await c.ok("alice", SKIP, { id: taxes, s: true })).setSkipContents).toMatchObject({ skipContents: true, contentsPrivate: true });
    const y2019 = await mkdir(d, "2019", taxes);
    const id = await upload(d, y2019, "1040.pdf", returnPdf());

    expect(await processItem(deps, id)).toBe("done");
    expect(calls).toEqual([]);
    expect((await doc(id))!.extractedText).toBeUndefined();
    expect(await item(id)).toMatchObject({ skipContents: false, contentsPrivate: true, contentsPrivateFrom: { name: "Taxes" }, hasText: false, description: null, processing: { status: "DONE", ai: "PRIVATE" } });
  });

  it("can mark a file private as it starts uploading, so it's never read", async () => {
    const d = await personal();
    const body = returnPdf();
    const t = (await c.ok("alice", BEGIN, { i: { driveId: d, name: "1040.pdf", size: body.length, skipContents: true } })).beginUpload;
    expect(await doc(t.item.id)).toMatchObject({ skipContents: true, contentsPrivate: true });
    expect((await fetch(t.url, { method: "PUT", body, headers: { "content-type": t.contentType } })).status).toBe(200);
    await c.ok("alice", COMPLETE, { id: t.item.id });

    expect(await processItem(deps, t.item.id)).toBe("done");
    expect(calls).toEqual([]);
    expect((await doc(t.item.id))!.extractedText).toBeUndefined();
    expect(await item(t.item.id)).toMatchObject({ skipContents: true, contentsPrivate: true, hasText: false, processing: { status: "DONE", ai: "PRIVATE" } });

    // Without it, a file follows its folder as before.
    const other = await upload(d, undefined, "notes.pdf", returnPdf());
    expect(await item(other)).toMatchObject({ skipContents: false, contentsPrivate: false });
  });

  it("still makes thumbnails for private images, without AI", async () => {
    const d = await personal();
    const f = await mkdir(d, "IDs");
    await c.ok("alice", SKIP, { id: f, s: true });
    const png = new Uint8Array(await sharp({ create: { width: 40, height: 30, channels: 3, background: "#fff" } }).png().toBuffer());
    const id = await upload(d, f, "passport.png", png);
    expect(await processItem(deps, id)).toBe("done");
    expect(calls).toEqual([]);
    expect((await doc(id))!.thumbs).toBeDefined();
  });

  it("masks numbers in what it stores and sends, AI's answer included", async () => {
    const d = await personal();
    const id = await upload(d, undefined, "1040.pdf", returnPdf());
    expect(await processItem(deps, id)).toBe("done");
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0])).not.toContain("123-45-6789");
    const saved = (await doc(id))!;
    expect(saved.extractedText).toContain("•••-••-6789");
    expect(saved.extractedText).not.toContain("123-45-6789");
    expect(new TextDecoder().decode(await deps.files.getBytes(saved.textKey!))).not.toContain("123-45-6789");
    expect(saved.description?.value).toBe("A 2019 tax return for •••-••-6789.");
  });

  it("forgets what was read when the setting goes on, keeping what people typed; reads again when it's off", async () => {
    const d = await personal();
    const taxes = await mkdir(d, "Taxes");
    const id = await upload(d, taxes, "1040.pdf", returnPdf());
    expect(await processItem(deps, id)).toBe("done");
    await c.ok("alice", UPDATE, { id, i: { people: ["Alice"] } });
    const textKey = (await doc(id))!.textKey!;

    queued = [];
    await c.ok("alice", SKIP, { id: taxes, s: true });
    const cleared = (await doc(id))!;
    expect(cleared).toMatchObject({ contentsPrivate: true, people: ["Alice"], tags: [] });
    expect(cleared.extractedText).toBeUndefined();
    expect(cleared.textKey).toBeUndefined();
    expect(cleared.description).toBeUndefined();
    await expect(deps.files.getBytes(textKey)).rejects.toThrow();
    expect(queued).toEqual([]);

    await c.ok("alice", SKIP, { id: taxes, s: false });
    expect((await doc(id))!.contentsPrivate).toBeUndefined();
    expect(queued).toEqual([id]);
    expect(await processItem(deps, id)).toBe("done");
    expect(await item(id)).toMatchObject({ hasText: true, processing: { ai: "DONE" } });
  });

  it("follows moves into and out of a private folder", async () => {
    const d = await personal();
    const priv = await mkdir(d, "Private");
    await c.ok("alice", SKIP, { id: priv, s: true });
    const box = await mkdir(d, "Box");
    const id = await upload(d, box, "1040.pdf", returnPdf());
    expect(await processItem(deps, id)).toBe("done");

    await c.ok("alice", MOVE, { ids: [box], d, p: priv });
    expect((await doc(box))!.contentsPrivate).toBe(true);
    expect((await doc(id))!).toMatchObject({ contentsPrivate: true, processing: { ai: "private" } });

    queued = [];
    await c.ok("alice", MOVE, { ids: [box], d, p: null });
    expect((await doc(id))!.contentsPrivate).toBeUndefined();
    expect(queued).toEqual([id]);
  });

  it("keeps a file private when a folder above still has the setting", async () => {
    const d = await personal();
    const outer = await mkdir(d, "Outer");
    const inner = await mkdir(d, "Inner", outer);
    await c.ok("alice", SKIP, { id: outer, s: true });
    await c.ok("alice", SKIP, { id: inner, s: true });
    await c.ok("alice", SKIP, { id: inner, s: false });
    expect(await item(inner)).toMatchObject({ skipContents: false, contentsPrivate: true, contentsPrivateFrom: { name: "Outer" } });
  });

  it("drops what was read when the setting goes on mid-run", async () => {
    const d = await personal();
    const f = await mkdir(d, "Taxes");
    const id = await upload(d, f, "1040.pdf", returnPdf());
    const slow: ProcessorDeps = {
      ...deps,
      ai: { describe: async () => (await c.ok("alice", SKIP, { id: f, s: true }), { description: "x", tags: [], text: "" }) },
    };
    expect(await processItem(slow, id)).toBe("done");
    expect((await doc(id))!).toMatchObject({ processing: { ai: "private" } });
    expect((await doc(id))!.extractedText).toBeUndefined();
  });

  it("lets an API key turn the setting on but not off, and viewers neither", async () => {
    const d = await personal();
    const f = await mkdir(d, "Taxes");
    expect((await c.as("alice", SKIP, { id: f, s: true }, { apiKey: true })).errors).toBeUndefined();
    expect(errorCode(await c.as("alice", SKIP, { id: f, s: false }, { apiKey: true }))).toBe("FORBIDDEN");
    expect(errorCode(await c.as("bob", SKIP, { id: f, s: true }))).toBe("NOT_FOUND");
  });
});
