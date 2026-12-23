import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createS3Client } from "../files/store.js";
import type { ItemDoc } from "../items/repository.js";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";

const DRIVES = `{ drives { id kind } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id } }`;
const BEGIN = `mutation ($i: BeginUploadInput!) { beginUpload(input: $i) { item { id name parentId path { id name } } } }`;

// Beginning a single upload only presigns a URL locally, so no S3 is needed: dummy credentials do.
process.env.AWS_ACCESS_KEY_ID ??= "test";
process.env.AWS_SECRET_ACCESS_KEY ??= "test";

describe("folder upload (R16)", () => {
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
    c = await testClient(db, { s3: createS3Client({ region: "us-west-2" }), bucket: "unused" });
    return () => c.close();
  });

  const personal = async () =>
    ((await c.ok("alice", DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id;
  const begin = (i: Record<string, unknown>) => c.as("alice", BEGIN, { i });
  const folders = () => db.collection<ItemDoc>("items").find({ kind: "folder" }).sort({ name: 1 }).toArray();

  it("puts each file in its folders, creating them under the parent", async () => {
    const d = await personal();
    const r = await begin({ driveId: d, name: "img.jpg", size: 1, relativePath: "Trip/Day 1" });
    const item = r.data!.beginUpload.item;
    expect(item.path.map((p: { name: string }) => p.name)).toEqual(["Trip", "Day 1"]);
    expect(item.parentId).toBe(item.path[1].id);
    const docs = await folders();
    expect(docs.map((f) => [f.name, f.pathText])).toEqual([
      ["Day 1", "Trip"],
      ["Trip", ""],
    ]);
  });

  it("creates each new folder once when many files of the upload arrive at the same time", async () => {
    const d = await personal();
    const paths = ["Trip", "Trip/Day 1", "Trip/Day 1", "Trip/Day 2", "Trip/Day 1/Beach", "Trip/Day 2"];
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) => begin({ driveId: d, name: `IMG_${i}.jpg`, size: 1, relativePath: paths[i % paths.length] })),
    );
    expect(results.filter((r) => r.errors)).toEqual([]);
    const docs = await folders();
    expect(docs.map((f) => `${f.pathText ? `${f.pathText} / ` : ""}${f.name}`).sort()).toEqual([
      "Trip",
      "Trip / Day 1",
      "Trip / Day 1 / Beach",
      "Trip / Day 2",
    ]);
    // Every file landed in the one folder for its path.
    const dayOne = docs.find((f) => f.name === "Day 1")!;
    const inDayOne = await db.collection<ItemDoc>("items").countDocuments({ kind: "file", parentId: dayOne._id });
    expect(inDayOne).toBe(10);
  });

  it("merges into a folder that's already there, ignoring case", async () => {
    const d = await personal();
    const trip = (await c.ok("alice", MKDIR, { d, n: "Trip" })).createFolder.id;
    const item = (await begin({ driveId: d, name: "a.jpg", size: 1, relativePath: "trip" })).data!.beginUpload.item;
    expect(item.parentId).toBe(trip);
    expect(await folders()).toHaveLength(1);
  });

  it("works under a folder and ignores stray slashes", async () => {
    const d = await personal();
    const p = (await c.ok("alice", MKDIR, { d, n: "Photos" })).createFolder.id;
    const item = (await begin({ driveId: d, parentId: p, name: "a.jpg", size: 1, relativePath: "/1990s//Xmas/" })).data!.beginUpload.item;
    expect(item.path.map((x: { name: string }) => x.name)).toEqual(["Photos", "1990s", "Xmas"]);
  });

  it("refuses when a file is where a folder needs to go", async () => {
    const d = await personal();
    await begin({ driveId: d, name: "Trip", size: 1 });
    const r = await begin({ driveId: d, name: "a.jpg", size: 1, relativePath: "Trip/Day 1" });
    expect(errorCode(r)).toBe("CONFLICT");
    expect(r.errors![0]!.extensions!.reason).toBe("FILE_IN_THE_WAY");
    expect(r.errors![0]!.message).toMatch(/A file named "Trip"/);
  });

  it("doesn't reuse a folder that's in the trash", async () => {
    const d = await personal();
    const old = (await c.ok("alice", MKDIR, { d, n: "Trip" })).createFolder.id;
    await db.collection<ItemDoc>("items").updateOne({ _id: new ObjectId(old) }, { $set: { trashed: true } });
    const item = (await begin({ driveId: d, name: "a.jpg", size: 1, relativePath: "Trip" })).data!.beginUpload.item;
    expect(item.parentId).not.toBe(old);
  });

  it("rejects bad folder names and paths that nest too deep", async () => {
    const d = await personal();
    expect(errorCode(await begin({ driveId: d, name: "a", size: 1, relativePath: "Trip/.." }))).toBe("BAD_USER_INPUT");
    const deep = Array.from({ length: 51 }, (_, i) => `f${i}`).join("/");
    expect(errorCode(await begin({ driveId: d, name: "a", size: 1, relativePath: deep }))).toBe("BAD_USER_INPUT");
    expect(await folders()).toHaveLength(0);
  });

  describe("empty folders (createFolderPath)", () => {
    const PATH = `mutation ($d: ID!, $p: ID, $path: String!) { createFolderPath(driveId: $d, parentId: $p, path: $path) { id name path { name } } }`;
    const mkpath = (vars: Record<string, unknown>, who = "alice") => c.as(who, PATH, vars);

    it("creates the folders along the path and returns the deepest, merging with ones already there", async () => {
      const d = await personal();
      await begin({ driveId: d, name: "img.jpg", size: 1, relativePath: "Trip/Day 1" });
      const r = await mkpath({ d, path: "trip/Day 2/Evening" });
      expect(r.errors).toBeUndefined();
      const deepest = (r.data as { createFolderPath: { name: string; path: { name: string }[] } }).createFolderPath;
      expect(deepest.name).toBe("Evening");
      expect(deepest.path.map((p) => p.name)).toEqual(["Trip", "Day 2"]);
      expect((await folders()).map((f) => f.name)).toEqual(["Day 1", "Day 2", "Evening", "Trip"]);
      // Again: nothing new.
      await mkpath({ d, path: "Trip/Day 2/Evening" });
      expect(await folders()).toHaveLength(4);
    });

    it("refuses an empty path, a file in the way, and people who can't add to the folder", async () => {
      const d = await personal();
      expect(errorCode(await mkpath({ d, path: "/" }))).toBe("BAD_USER_INPUT");
      await begin({ driveId: d, name: "Notes", size: 1 });
      expect(errorCode(await mkpath({ d, path: "Notes/Inside" }))).toBe("CONFLICT");
      expect(errorCode(await mkpath({ d, path: "Elsewhere" }, "bob"))).toBe("NOT_FOUND");
      expect(await folders()).toHaveLength(0);
    });
  });
});
