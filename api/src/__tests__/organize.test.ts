import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ItemDoc } from "../items/repository.js";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";

const DRIVES = `{ drives { id kind } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SET = `mutation ($d: ID!, $u: ID!, $r: DriveRole) { setMember(driveId: $d, user: { userId: $u }, role: $r) { id } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id } }`;
const ITEM = `id name parentId ext category path { id name } description { value source } tags { name source } people place date lastEditor { id name }`;
const RENAME = `mutation ($id: ID!, $n: String!) { renameItem(id: $id, name: $n) { ${ITEM} } }`;
const MOVE = `mutation ($ids: [ID!]!, $d: ID!, $p: ID) { moveItems(ids: $ids, driveId: $d, parentId: $p) { ${ITEM} } }`;
const META = `mutation ($id: ID!, $in: MetadataInput!) { updateMetadata(id: $id, input: $in) { ${ITEM} } }`;

describe("rename, move and metadata (R18, R19, N9)", () => {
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
    c = await testClient(db);
    return () => c.close();
  });

  const items = () => db.collection<ItemDoc>("items");
  const doc = async (id: string) => (await items().findOne({ _id: new ObjectId(id) }))!;
  const personal = async (user: string) =>
    ((await c.ok(user, DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id;
  const mkdir = async (user: string, d: string, n: string, p?: string): Promise<string> => (await c.ok(user, MKDIR, { d, p, n })).createFolder.id;
  /** A finished file, inserted directly (uploads have their own tests). */
  const file = async (user: string, d: string, name: string, parent?: string, extra: Partial<ItemDoc> = {}): Promise<string> => {
    const p = parent ? await doc(parent) : null;
    const ancestors = p ? [...p.ancestors, { _id: p._id, name: p.name }] : [];
    const _id = new ObjectId();
    await items().insertOne({
      _id,
      driveId: new ObjectId(d),
      kind: "file",
      name,
      parentId: p?._id ?? null,
      ancestors,
      pathText: ancestors.map((a) => a.name).join(" / "),
      uploaderId: user,
      uploaderName: user,
      lastEditorId: user,
      createdAt: new Date(0),
      modifiedAt: new Date(0),
      mimeType: "application/pdf",
      ext: "pdf",
      category: "pdf",
      size: 10,
      s3Key: `drives/${d}/${_id}`,
      uploadStatus: "ready",
      tags: [],
      trashed: false,
      ...extra,
    });
    return _id.toHexString();
  };
  const sharedDrive = async (members: Record<string, string>) => {
    const d = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id;
    for (const [u, r] of Object.entries(members)) {
      await c.ok(u, DRIVES);
      await c.ok("alice", SET, { d, u, r });
    }
    return d;
  };

  describe("item", () => {
    const GET = `query ($id: ID!) { item(id: $id) { name myRole drive { name kind } path { name } } }`;

    it("returns an item with your role and its drive, hiding what you can't see", async () => {
      const d = await sharedDrive({ vi: "VIEWER" });
      const folder = await mkdir("alice", d, "Letters");
      const f = await file("alice", d, "a.pdf", folder);
      expect((await c.ok("vi", GET, { id: f })).item).toEqual({ name: "a.pdf", myRole: "VIEWER", drive: { name: "Family", kind: "SHARED" }, path: [{ name: "Letters" }] });
      expect((await c.ok("alice", GET, { id: f })).item.myRole).toBe("MANAGER");
      expect(errorCode(await c.as("mallory", GET, { id: f }))).toBe("NOT_FOUND");
      const t = await file("alice", d, "t.pdf", undefined, { trashed: true });
      expect(errorCode(await c.as("alice", GET, { id: t }))).toBe("NOT_FOUND");
    });
  });

  describe("renameItem", () => {
    it("renames a folder and rewrites the paths below it", async () => {
      const d = await personal("alice");
      const photos = await mkdir("alice", d, "Photos");
      const y = await mkdir("alice", d, "1990s", photos);
      const deep = await mkdir("alice", d, "Xmas", y);
      const f = await file("alice", d, "tree.pdf", deep);

      const r = (await c.ok("alice", RENAME, { id: photos, n: "Family Photos" })).renameItem;
      expect(r.name).toBe("Family Photos");
      expect((await doc(f)).ancestors.map((a) => a.name)).toEqual(["Family Photos", "1990s", "Xmas"]);
      expect((await doc(f)).pathText).toBe("Family Photos / 1990s / Xmas");
      expect((await doc(deep)).pathText).toBe("Family Photos / 1990s");
    });

    it("keeps a name that looks like a field path as a name", async () => {
      const d = await personal("alice");
      const a = await mkdir("alice", d, "A");
      const f = await file("alice", d, "x.pdf", a);
      await c.ok("alice", RENAME, { id: a, n: "$name" });
      expect((await doc(f)).pathText).toBe("$name");
    });

    it("gives a file the type of its new extension, and records who renamed it", async () => {
      const d = await personal("alice");
      const f = await file("alice", d, "notes.pdf", undefined, { lastEditorId: "someone" });
      const r = (await c.ok("alice", RENAME, { id: f, n: "notes.txt" })).renameItem;
      expect(r).toMatchObject({ ext: "txt", category: "text", lastEditor: { id: "alice", name: "Alice" } });
      expect((await doc(f)).modifiedAt.getTime()).toBeGreaterThan(0);
    });

    it("refuses a name in use (ignoring case), but allows changing only the case", async () => {
      const d = await personal("alice");
      await file("alice", d, "Budget.xlsx");
      const f = await file("alice", d, "draft.xlsx");
      const r = await c.as("alice", RENAME, { id: f, n: "budget.XLSX" });
      expect(errorCode(r)).toBe("CONFLICT");
      expect(r.errors![0]!.extensions!.reason).toBe("NAME_TAKEN");
      expect((await c.ok("alice", RENAME, { id: f, n: "Draft.xlsx" })).renameItem.name).toBe("Draft.xlsx");
    });

    it("rejects bad names", async () => {
      const d = await personal("alice");
      const f = await file("alice", d, "a.pdf");
      for (const n of ["", "a/b", ".."]) expect(errorCode(await c.as("alice", RENAME, { id: f, n }))).toBe("BAD_USER_INPUT");
    });

    it("lets editors rename; viewers get FORBIDDEN and outsiders NOT_FOUND", async () => {
      const d = await sharedDrive({ ed: "EDITOR", vi: "VIEWER" });
      const f = await file("alice", d, "a.pdf");
      expect((await c.ok("ed", RENAME, { id: f, n: "b.pdf" })).renameItem.name).toBe("b.pdf");
      expect(errorCode(await c.as("vi", RENAME, { id: f, n: "c.pdf" }))).toBe("FORBIDDEN");
      expect(errorCode(await c.as("mallory", RENAME, { id: f, n: "c.pdf" }))).toBe("NOT_FOUND");
    });

    it("can't touch trashed or still-uploading items", async () => {
      const d = await personal("alice");
      const t = await file("alice", d, "t.pdf", undefined, { trashed: true });
      const u = await file("alice", d, "u.pdf", undefined, { uploadStatus: "uploading" });
      expect(errorCode(await c.as("alice", RENAME, { id: t, n: "x.pdf" }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("alice", RENAME, { id: u, n: "x.pdf" }))).toBe("NOT_FOUND");
    });
  });

  describe("moveItems", () => {
    it("moves a folder and its whole subtree, and back to the root", async () => {
      const d = await personal("alice");
      const archive = await mkdir("alice", d, "Archive");
      const old = await mkdir("alice", d, "Old", archive);
      const photos = await mkdir("alice", d, "Photos");
      const y = await mkdir("alice", d, "1990s", photos);
      const f = await file("alice", d, "beach.jpg", y);

      const [moved] = (await c.ok("alice", MOVE, { ids: [photos], d, p: old })).moveItems;
      expect(moved).toMatchObject({ parentId: old, path: [{ id: archive, name: "Archive" }, { id: old, name: "Old" }] });
      expect((await doc(f)).ancestors.map((a) => a.name)).toEqual(["Archive", "Old", "Photos", "1990s"]);
      expect((await doc(f)).pathText).toBe("Archive / Old / Photos / 1990s");
      expect((await doc(y)).pathText).toBe("Archive / Old / Photos");

      await c.ok("alice", MOVE, { ids: [photos], d, p: null });
      expect((await doc(photos)).parentId).toBeNull();
      expect((await doc(f)).pathText).toBe("Photos / 1990s");
    });

    it("moves several items at once, leaving ones already there alone", async () => {
      const d = await personal("alice");
      const dest = await mkdir("alice", d, "Dest");
      const a = await file("alice", d, "a.pdf");
      const b = await file("alice", d, "b.pdf");
      const here = await file("alice", d, "here.pdf", dest);
      const r = (await c.ok("alice", MOVE, { ids: [a, b, here], d, p: dest })).moveItems;
      expect(r.map((i: { id: string; parentId: string }) => [i.id, i.parentId])).toEqual([[a, dest], [b, dest], [here, dest]]);
      expect((await doc(here)).modifiedAt.getTime()).toBe(0);
    });

    it("refuses to put a folder inside itself or its descendants", async () => {
      const d = await personal("alice");
      const a = await mkdir("alice", d, "A");
      const b = await mkdir("alice", d, "B", a);
      for (const p of [a, b]) {
        const r = await c.as("alice", MOVE, { ids: [a], d, p });
        expect(errorCode(r)).toBe("BAD_USER_INPUT");
        expect(r.errors![0]!.extensions!.reason).toBe("MOVE_CYCLE");
      }
      expect((await doc(a)).parentId).toBeNull();
    });

    it("moves nothing when a name is taken there, or used twice among the items", async () => {
      const d = await personal("alice");
      const dest = await mkdir("alice", d, "Dest");
      await file("alice", d, "Report.pdf", dest);
      const other = await mkdir("alice", d, "Other");
      const free = await file("alice", d, "free.pdf");
      const clash = await file("alice", d, "report.pdf");
      const r = await c.as("alice", MOVE, { ids: [free, clash], d, p: dest });
      expect(errorCode(r)).toBe("CONFLICT");
      expect(r.errors![0]!.message.toLowerCase()).toContain("report.pdf");
      expect((await doc(free)).parentId).toBeNull();

      const twin = await file("alice", d, "FREE.pdf", other);
      expect(errorCode(await c.as("alice", MOVE, { ids: [free, twin], d, p: dest }))).toBe("CONFLICT");
    });

    it("stays within a drive", async () => {
      const mine = await personal("alice");
      const fam = await sharedDrive({});
      const f = await file("alice", mine, "a.pdf");
      const r = await c.as("alice", MOVE, { ids: [f], d: fam, p: null });
      expect(r.errors![0]!.extensions!.reason).toBe("CROSS_DRIVE");
    });

    it("needs edit rights on the items and the destination", async () => {
      const d = await sharedDrive({ ed: "EDITOR", vi: "VIEWER" });
      const dest = await mkdir("alice", d, "Dest");
      const f = await file("alice", d, "a.pdf");
      expect(errorCode(await c.as("vi", MOVE, { ids: [f], d, p: dest }))).toBe("FORBIDDEN");
      expect(errorCode(await c.as("mallory", MOVE, { ids: [f], d, p: dest }))).toBe("NOT_FOUND");
      expect((await c.ok("ed", MOVE, { ids: [f], d, p: dest })).moveItems[0].parentId).toBe(dest);
      const mine = await personal("ed");
      const theirs = await file("alice", d, "b.pdf");
      expect(errorCode(await c.as("ed", MOVE, { ids: [theirs], d: mine, p: null }))).toBe("BAD_USER_INPUT");
    });

    it("refuses a move that would nest folders too deep", async () => {
      const d = await personal("alice");
      let parent: string | undefined;
      for (let i = 0; i < 60; i++) parent = await mkdir("alice", d, `L${i}`, parent);
      let other: string | undefined;
      const top = (other = await mkdir("alice", d, "Top"));
      for (let i = 0; i < 45; i++) other = await mkdir("alice", d, `M${i}`, other);
      expect(errorCode(await c.as("alice", MOVE, { ids: [top], d, p: parent }))).toBe("BAD_USER_INPUT");
    }, 30_000);
  });

  describe("updateMetadata", () => {
    it("sets description, tags, people, place and date as the user's", async () => {
      const d = await personal("alice");
      const f = await file("alice", d, "wedding.mov", undefined, { lastEditorId: "bob" });
      const r = (
        await c.ok("alice", META, {
          id: f,
          in: { description: "  Mom and Dad's wedding  ", tags: ["wedding", "Wedding", " family ", ""], people: ["Mom", "Dad"], place: "Portland", date: "1985-6-1" },
        })
      ).updateMetadata;
      expect(r).toMatchObject({
        description: { value: "Mom and Dad's wedding", source: "USER" },
        tags: [{ name: "wedding", source: "USER" }, { name: "family", source: "USER" }],
        people: ["Mom", "Dad"],
        place: "Portland",
        date: "1985-06-01",
        lastEditor: { id: "alice" },
      });
    });

    it("changes only what's given, and clears with null or empty", async () => {
      const d = await personal("alice");
      const f = await file("alice", d, "x.pdf", undefined, {
        description: { value: "AI says", source: "ai" },
        tags: [{ name: "old", source: "ai" }],
        place: "Here",
        people: ["Me"],
      });
      const r = (await c.ok("alice", META, { id: f, in: { place: null, people: [], tags: ["new"] } })).updateMetadata;
      expect(r).toMatchObject({ description: { value: "AI says", source: "AI" }, place: null, people: [], tags: [{ name: "new", source: "USER" }] });
      const stored = await doc(f);
      expect(stored).not.toHaveProperty("place");
      expect(stored).not.toHaveProperty("people");
      expect((await c.ok("alice", META, { id: f, in: { description: " " } })).updateMetadata.description).toBeNull();
    });

    it("rejects dates that don't exist and lists that are too long", async () => {
      const d = await personal("alice");
      const f = await file("alice", d, "x.pdf");
      for (const input of [{ date: "1985-02-30" }, { date: "June 1985" }, { tags: Array.from({ length: 51 }, (_, i) => `t${i}`) }, { description: "x".repeat(5001) }]) {
        expect(errorCode(await c.as("alice", META, { id: f, in: input }))).toBe("BAD_USER_INPUT");
      }
    });

    it("works on folders, for editors only", async () => {
      const d = await sharedDrive({ vi: "VIEWER" });
      const folder = await mkdir("alice", d, "Letters");
      expect((await c.ok("alice", META, { id: folder, in: { tags: ["letters"] } })).updateMetadata.tags).toEqual([{ name: "letters", source: "USER" }]);
      expect(errorCode(await c.as("vi", META, { id: folder, in: { tags: [] } }))).toBe("FORBIDDEN");
    });
  });
});
