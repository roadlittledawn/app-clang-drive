import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DriveDoc } from "../drives/repository.js";
import { categoryOf, extensionOf } from "../files/naming.js";
import type { FolderRef, ItemDoc } from "../items/repository.js";
import { CASES, ITEMS, type FixtureItem } from "../search/relevance.fixture.js";
import { hasAtlasLocal, startAtlasLocal, waitForSync } from "../test/atlas.js";
import { errorCode, testClient } from "../test/client.js";

const DRIVES = `{ drives { id kind } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SEARCH = `query ($q: String!, $f: SearchFilters, $a: String, $n: Int) {
  search(q: $q, filters: $f, after: $a, first: $n) {
    text
    applied { categories kind owner drive modifiedFrom modifiedBefore ignored }
    hits { score driveName item { id name path { name } } highlights { field parts { text hit } } }
    nextCursor
  }
}`;

const PEOPLE = { alice: "Alice", mom: "Mom", dad: "Dad", bob: "Bob" } as const;

/** Inserts the fixture: folders along each path (once), then the items, with real-looking fields. */
async function load(db: Db, driveIds: Record<FixtureItem["drive"], ObjectId>) {
  const items = db.collection<ItemDoc>("items");
  const folders = new Map<string, ItemDoc>();
  const base = Date.UTC(2026, 5, 1);
  let n = 0;
  const doc = (name: string, kind: "file" | "folder", drive: FixtureItem["drive"], ancestors: FolderRef[], it: Partial<FixtureItem> = {}): ItemDoc => {
    const uploader = it.uploader ?? "alice";
    const modifiedAt = it.modified ? new Date(`${it.modified}T12:00:00Z`) : new Date(base - n++ * 86_400_000);
    return {
      _id: new ObjectId(),
      driveId: driveIds[drive],
      kind,
      name,
      parentId: ancestors.at(-1)?._id ?? null,
      ancestors,
      pathText: ancestors.map((a) => a.name).join(" / "),
      uploaderId: uploader,
      uploaderName: PEOPLE[uploader],
      lastEditorId: uploader,
      createdAt: modifiedAt,
      modifiedAt,
      tags: (it.tags ?? []).map((t) => ({ name: t, source: "user" as const })),
      trashed: it.trashed ?? false,
      ...(kind === "file" && {
        mimeType: "application/octet-stream",
        ext: extensionOf(name),
        category: categoryOf(name, "application/octet-stream"),
        size: 1000,
        s3Key: "x",
        uploadStatus: it.uploading ? ("uploading" as const) : ("ready" as const),
      }),
      ...(it.description && { description: { value: it.description, source: "user" } }),
      ...(it.people && { people: it.people }),
      ...(it.place && { place: it.place }),
      ...(it.text && { extractedText: it.text }),
    } as ItemDoc;
  };
  const folderFor = async (drive: FixtureItem["drive"], path: string | undefined, uploader: FixtureItem["uploader"]): Promise<FolderRef[]> => {
    const refs: FolderRef[] = [];
    for (const name of path ? path.split("/") : []) {
      const key = `${drive}:${[...refs.map((r) => r.name), name].join("/")}`;
      let f = folders.get(key);
      if (!f) {
        f = doc(name, "folder", drive, [...refs], { uploader });
        await items.insertOne(f);
        folders.set(key, f);
      }
      refs.push({ _id: f._id, name: f.name });
    }
    return refs;
  };
  for (const it of ITEMS) {
    const ancestors = await folderFor(it.drive, it.path, it.uploader);
    const key = `${it.drive}:${[...ancestors.map((a) => a.name), it.name].join("/")}`;
    if (it.kind === "folder" && folders.has(key)) continue;
    const d = doc(it.name, it.kind ?? "file", it.drive, ancestors, it);
    await items.insertOne(d);
    if (it.kind === "folder") folders.set(key, d);
  }
}

describe.skipIf(!hasAtlasLocal)("search (R40–R46) against Atlas Local", () => {
  let atlas: Awaited<ReturnType<typeof startAtlasLocal>>;
  let c: Awaited<ReturnType<typeof testClient>>;

  beforeAll(async () => {
    atlas = await startAtlasLocal();
    c = await testClient(atlas.db);
    const personal = async (user: string) =>
      new ObjectId(((await c.ok(user, DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id);
    const mine = await personal("alice");
    const bobs = await personal("bob");
    await c.ok("mom", DRIVES);
    await c.ok("dad", DRIVES);
    const family = new ObjectId((await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id);
    await load(atlas.db, { mine, family, bobs });
    await waitForSync(atlas.db);
  }, 240_000);

  afterAll(async () => {
    await c?.close();
    await atlas?.stop();
  });

  const search = async (q: string, vars: Record<string, unknown> = {}, user = "alice") => (await c.ok(user, SEARCH, { q, ...vars })).search;
  const names = async (q: string) => ((await search(q)).hits as { item: { name: string } }[]).map((h) => h.item.name);

  describe("relevance fixture", () => {
    it.each(CASES)("$q: $why", async (tc) => {
      const got = await names(tc.q);
      const context = `results for "${tc.q}": ${JSON.stringify(got.slice(0, 6))}`;
      if (tc.none) expect(got, context).toEqual([]);
      if (tc.first) expect(got[0], context).toBe(tc.first);
      for (const name of tc.top3 ?? []) expect(got.slice(0, 3), context).toContain(name);
      for (const name of tc.mustNot ?? []) expect(got, context).not.toContain(name);
      if (tc.before) {
        const [a, b] = tc.before.map((x) => got.indexOf(x));
        expect(a, context).toBeGreaterThanOrEqual(0);
        expect(b, context).toBeGreaterThan(a!);
      }
    });
  });

  it("says where each match is and highlights text matches (R43)", async () => {
    const page = await search("cinnamon");
    const hit = page.hits[0];
    expect(hit.item.name).toBe("Apple pie.pdf");
    expect(hit.driveName).toBe("Family");
    expect(hit.item.path.map((p: { name: string }) => p.name)).toEqual(["Grandma's Recipes"]);
    const parts = hit.highlights[0].parts as { text: string; hit: boolean }[];
    expect(hit.highlights[0].field).toBe("extractedText");
    expect(parts.filter((p) => p.hit).map((p) => p.text.toLowerCase())).toEqual(["cinnamon"]);
  });

  it("reads filters out of the query and reports them", async () => {
    const page = await search('type:pdf owner:me in:"My Files" after:2024 before:2025-01 type:banana lease');
    expect(page.text).toBe("lease");
    expect(page.applied).toEqual({
      categories: ["pdf"],
      kind: null,
      owner: "me",
      drive: "My Files",
      modifiedFrom: "2024-01-01T00:00:00.000Z",
      modifiedBefore: "2025-01-01T00:00:00.000Z",
      ignored: ["type:banana"],
    });
  });

  it("filters to a folder at any depth", async () => {
    const recipes = (await search("type:folder grandma")).hits[0].item.id;
    const got = (await search("pie", { f: { folderId: recipes } })).hits.map((h: { item: { name: string } }) => h.item.name);
    expect(got).toEqual(["Apple pie.pdf"]);
  });

  it("pages through results without repeats, and refuses a cursor from another search", async () => {
    const all = (await search("type:pdf", { n: 50 })).hits.map((h: { item: { id: string } }) => h.item.id);
    expect(all.length).toBeGreaterThan(6);
    const seen: string[] = [];
    let after: string | null = null;
    do {
      const page: { hits: { item: { id: string } }[]; nextCursor: string | null } = await search("type:pdf", { n: 4, a: after });
      seen.push(...page.hits.map((h) => h.item.id));
      after = page.nextCursor;
    } while (after);
    expect(seen).toEqual(all);

    const first = await search("budget", { n: 1 });
    expect(first.nextCursor).not.toBeNull();
    const r = await c.as("alice", SEARCH, { q: "garden", n: 1, a: first.nextCursor });
    expect(errorCode(r)).toBe("BAD_USER_INPUT");
  });

  it("finds nothing for someone with no access, and nothing for an empty query", async () => {
    expect((await search("budget", {}, "mallory")).hits).toEqual([]);
    expect((await search("   ")).hits).toEqual([]);
  });

  it("finds what's shared with you, and nothing beside it (R35, R45)", async () => {
    const SHARE = `mutation ($id: ID!, $u: PrincipalInput!) { share(itemId: $id, user: $u, role: VIEWER) { role } }`;
    const bobs = await atlas.db.collection<DriveDoc>("drives").findOne({ kind: "personal", ownerId: "bob" });
    const base = { driveId: bobs!._id, uploaderId: "bob", uploaderName: "Bob", lastEditorId: "bob", createdAt: new Date(), modifiedAt: new Date(), tags: [], trashed: false };
    const folder = { ...base, _id: new ObjectId(), kind: "folder" as const, name: "Garage", parentId: null, ancestors: [], pathText: "" };
    const inside = { ...base, _id: new ObjectId(), kind: "file" as const, name: "Workbench blueprints.pdf", parentId: folder._id, ancestors: [{ _id: folder._id, name: "Garage" }], pathText: "Garage", uploadStatus: "ready" as const };
    const beside = { ...base, _id: new ObjectId(), kind: "file" as const, name: "Surprise party blueprints.pdf", parentId: null, ancestors: [], pathText: "", uploadStatus: "ready" as const };
    await atlas.db.collection("items").insertMany([folder, inside, beside]);
    await waitForSync(atlas.db);
    expect(await names("blueprints")).toEqual([]);

    await c.ok("bob", SHARE, { id: folder._id.toHexString(), u: { userId: "alice" } });
    const page = await search("blueprints");
    expect(page.hits.map((h: { item: { name: string } }) => h.item.name)).toEqual(["Workbench blueprints.pdf"]);
    expect(page.hits[0]).toMatchObject({ driveName: "Shared with me", item: { path: [{ name: "Garage" }] } });
    expect(await names("surprise")).toEqual([]);
  });

  it("finds a new file by name within seconds of it appearing (R46)", async () => {
    const before = await names("zeppelin");
    expect(before).toEqual([]);
    const drive = await atlas.db.collection<DriveDoc>("drives").findOne({ kind: "personal", ownerId: "alice" });
    await atlas.db.collection("items").insertOne({
      _id: new ObjectId(),
      driveId: drive!._id,
      kind: "file",
      name: "Zeppelin tickets.pdf",
      parentId: null,
      ancestors: [],
      pathText: "",
      uploaderId: "alice",
      uploaderName: "Alice",
      lastEditorId: "alice",
      createdAt: new Date(),
      modifiedAt: new Date(),
      tags: [],
      trashed: false,
      uploadStatus: "ready",
    });
    const start = Date.now();
    await expect.poll(() => names("zeppelin"), { timeout: 60_000, interval: 250 }).toEqual(["Zeppelin tickets.pdf"]);
    expect(Date.now() - start).toBeLessThan(60_000);
  });
});
