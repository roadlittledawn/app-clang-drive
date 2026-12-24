import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ItemDoc } from "../items/repository.js";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";

const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SET = `mutation ($d: ID!, $u: ID!, $r: DriveRole) { setMember(driveId: $d, user: { userId: $u }, role: $r) { id } }`;
const DRIVES = `{ drives { id kind } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id name kind parentId path { id name } uploaderName } }`;
const LIST = `query ($d: ID!, $f: ID, $s: SortInput, $a: String, $n: Int) {
  folder(driveId: $d, id: $f, sort: $s, after: $a, first: $n) { myRole folder { id name } drive { id } items { id name kind } nextCursor }
}`;

describe("folders and listing", () => {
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

  const personal = async (user: string) =>
    ((await c.ok(user, DRIVES)).drives as { id: string; kind: string }[]).find((d) => d.kind === "PERSONAL")!.id;
  const mkdir = async (user: string, d: string, n: string, p?: string) => (await c.ok(user, MKDIR, { d, p, n })).createFolder;
  const list = async (user: string, d: string, f?: string, s?: object, a?: string, n?: number) =>
    (await c.ok(user, LIST, { d, f, s, a, n })).folder;

  describe("createFolder (R12)", () => {
    it("nests folders and records the path", async () => {
      const d = await personal("alice");
      const a = await mkdir("alice", d, "Photos");
      const b = await mkdir("alice", d, "1990s", a.id);
      const x = await mkdir("alice", d, "Christmas", b.id);
      expect(a).toMatchObject({ kind: "FOLDER", parentId: null, path: [], uploaderName: "Alice" });
      expect(x.path).toEqual([{ id: a.id, name: "Photos" }, { id: b.id, name: "1990s" }]);
      expect(x.parentId).toBe(b.id);
      const doc = await db.collection<ItemDoc>("items").findOne({ _id: new ObjectId(x.id) });
      expect(doc!.pathText).toBe("Photos / 1990s");

      expect((await list("alice", d)).items.map((i: { name: string }) => i.name)).toEqual(["Photos"]);
      const inB = await list("alice", d, b.id);
      expect(inB.folder).toEqual({ id: b.id, name: "1990s" });
      expect(inB.items.map((i: { name: string }) => i.name)).toEqual(["Christmas"]);
    });

    it("refuses a name already used in the folder, ignoring case", async () => {
      const d = await personal("alice");
      const a = await mkdir("alice", d, "Photos");
      const r = await c.as("alice", MKDIR, { d, n: "photos" });
      expect(errorCode(r)).toBe("CONFLICT");
      expect(r.errors![0]!.extensions!.reason).toBe("NAME_TAKEN");
      // The same name elsewhere is fine.
      await mkdir("alice", d, "Photos", a.id);
    });

    it("lets one of two concurrent creates with the same name win", async () => {
      const d = await personal("alice");
      const results = await Promise.all(Array.from({ length: 5 }, () => c.as("alice", MKDIR, { d, n: "Taxes" })));
      expect(results.filter((r) => !r.errors)).toHaveLength(1);
      expect(results.filter((r) => errorCode(r) === "CONFLICT")).toHaveLength(4);
    });

    it("allows reusing the name of something in the trash", async () => {
      const d = await personal("alice");
      const a = await mkdir("alice", d, "Old");
      await db.collection("items").updateOne({ _id: new ObjectId(a.id) }, { $set: { trashed: true } });
      await mkdir("alice", d, "Old");
    });

    it("validates the name", async () => {
      const d = await personal("alice");
      for (const n of ["", "  ", "a/b", "a\\b", ".", "..", "x".repeat(256)]) {
        expect(errorCode(await c.as("alice", MKDIR, { d, n })), n).toBe("BAD_USER_INPUT");
      }
    });
  });

  describe("access", () => {
    it("lets viewers list, editors create, and hides everything from outsiders (N1)", async () => {
      await c.ok("vic", DRIVES);
      await c.ok("eve", DRIVES);
      const d = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id;
      await c.ok("alice", SET, { d, u: "vic", r: "VIEWER" });
      await c.ok("alice", SET, { d, u: "eve", r: "EDITOR" });
      const f = await mkdir("eve", d, "Recipes");

      expect((await list("vic", d)).myRole).toBe("VIEWER");
      expect((await list("vic", d, f.id)).items).toEqual([]);
      expect(errorCode(await c.as("vic", MKDIR, { d, p: f.id, n: "Mine" }))).toBe("FORBIDDEN");
      expect(errorCode(await c.as("mallory", LIST, { d }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("mallory", LIST, { d, f: f.id }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("mallory", MKDIR, { d, n: "x" }))).toBe("NOT_FOUND");
    });

    it("hides another person's personal drive", async () => {
      const d = await personal("alice");
      const f = await mkdir("alice", d, "Private");
      expect(errorCode(await c.as("bob", LIST, { d }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("bob", LIST, { d, f: f.id }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("bob", MKDIR, { d, p: f.id, n: "x" }))).toBe("NOT_FOUND");
    });

    it("rejects a folder from another drive, a file, a trashed folder and a bad id", async () => {
      const mine = await personal("alice");
      const other = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id;
      const elsewhere = await mkdir("alice", other, "Elsewhere");
      expect(errorCode(await c.as("alice", LIST, { d: mine, f: elsewhere.id }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("alice", MKDIR, { d: mine, p: elsewhere.id, n: "x" }))).toBe("NOT_FOUND");

      const file = await insertFile(mine, null, { name: "a.txt" });
      expect(errorCode(await c.as("alice", LIST, { d: mine, f: file.toHexString() }))).toBe("NOT_FOUND");
      const gone = await mkdir("alice", mine, "Gone");
      await db.collection("items").updateOne({ _id: new ObjectId(gone.id) }, { $set: { trashed: true } });
      expect(errorCode(await c.as("alice", LIST, { d: mine, f: gone.id }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("alice", LIST, { d: mine, f: "nope" }))).toBe("NOT_FOUND");
    });
  });

  // Files arrive with uploads (task 13); here they're inserted directly.
  async function insertFile(
    driveId: string,
    parentId: ObjectId | null,
    f: { name: string; size?: number; ext?: string; modifiedAt?: Date; trashed?: boolean; uploading?: boolean },
  ): Promise<ObjectId> {
    const _id = new ObjectId();
    const now = f.modifiedAt ?? new Date();
    await db.collection("items").insertOne({
      _id,
      driveId: new ObjectId(driveId),
      kind: "file",
      name: f.name,
      parentId,
      ancestors: [],
      pathText: "",
      uploaderId: "alice",
      uploaderName: "Alice",
      lastEditorId: "alice",
      createdAt: now,
      modifiedAt: now,
      size: f.size ?? 1,
      ext: f.ext ?? (f.name.includes(".") ? f.name.split(".").pop()! : ""),
      mimeType: "application/octet-stream",
      uploadStatus: f.uploading ? "uploading" : "ready",
      tags: [],
      trashed: f.trashed ?? false,
    });
    return _id;
  }

  describe("sorting (R14)", () => {
    let d: string;
    beforeEach(async () => {
      d = await personal("alice");
      await mkdir("alice", d, "zebra folder");
      await mkdir("alice", d, "Apple folder");
      const day = (n: number) => new Date(Date.UTC(2026, 0, n));
      await insertFile(d, null, { name: "Scan 10.pdf", size: 300, modifiedAt: day(3) });
      await insertFile(d, null, { name: "scan 2.pdf", size: 100, modifiedAt: day(1) });
      await insertFile(d, null, { name: "Budget.xlsx", size: 200, modifiedAt: day(2) });
      await insertFile(d, null, { name: "notes.txt", size: 50, modifiedAt: day(4) });
      await insertFile(d, null, { name: "hidden.txt", trashed: true });
      await insertFile(d, null, { name: "partial.bin", uploading: true });
    });
    const names = async (field: string, direction: string) =>
      (await list("alice", d, undefined, { field, direction })).items.map((i: { name: string }) => i.name);

    it("sorts by name, folders first, ignoring case and comparing numbers", async () => {
      expect(await names("NAME", "ASC")).toEqual(["Apple folder", "zebra folder", "Budget.xlsx", "notes.txt", "scan 2.pdf", "Scan 10.pdf"]);
      expect(await names("NAME", "DESC")).toEqual(["zebra folder", "Apple folder", "Scan 10.pdf", "scan 2.pdf", "notes.txt", "Budget.xlsx"]);
    });

    it("sorts by modified date", async () => {
      const files = (await names("MODIFIED", "DESC")).slice(2);
      expect(files).toEqual(["notes.txt", "Scan 10.pdf", "Budget.xlsx", "scan 2.pdf"]);
    });

    it("sorts by size, with folders by name", async () => {
      expect(await names("SIZE", "DESC")).toEqual(["Apple folder", "zebra folder", "Scan 10.pdf", "Budget.xlsx", "scan 2.pdf", "notes.txt"]);
    });

    it("sorts by type, then name", async () => {
      expect(await names("TYPE", "ASC")).toEqual(["Apple folder", "zebra folder", "scan 2.pdf", "Scan 10.pdf", "notes.txt", "Budget.xlsx"]);
    });

    it("leaves out trashed items and in-flight uploads", async () => {
      const all = await names("NAME", "ASC");
      expect(all).not.toContain("hidden.txt");
      expect(all).not.toContain("partial.bin");
    });
  });

  describe("pagination", () => {
    it("pages through every sort without gaps or repeats, in the same order as one big read", async () => {
      const d = await personal("alice");
      for (let i = 1; i <= 23; i++) await mkdir("alice", d, `Folder ${i}`);
      const exts = ["pdf", "jpg", "txt", "docx"];
      const base = Date.UTC(2026, 0, 1);
      for (let i = 1; i <= 120; i++) {
        // Deliberate ties in size, type and date, so the _id tie-breaker matters.
        await insertFile(d, null, { name: `File ${i}.${exts[i % 4]}`, size: i % 7, modifiedAt: new Date(base + (i % 9) * 3600_000) });
      }
      for (const field of ["NAME", "MODIFIED", "SIZE", "TYPE"]) {
        for (const direction of ["ASC", "DESC"]) {
          const s = { field, direction };
          const seen: string[] = [];
          let after: string | undefined;
          let pages = 0;
          do {
            const page = await list("alice", d, undefined, s, after, 17);
            seen.push(...page.items.map((i: { id: string }) => i.id));
            after = page.nextCursor ?? undefined;
            pages++;
          } while (after && pages < 50);
          const whole = [
            ...(await list("alice", d, undefined, s, undefined, 100)).items,
          ].map((i: { id: string }) => i.id);
          expect(seen, `${field} ${direction}`).toHaveLength(143);
          expect(new Set(seen).size, `${field} ${direction}`).toBe(143);
          expect(seen.slice(0, 100), `${field} ${direction}`).toEqual(whole);
          expect(seen, `${field} ${direction} vs reference`).toEqual(await reference(d, field, direction));
          expect(pages).toBe(Math.ceil(143 / 17));
        }
      }
    });

    /** The expected order, computed here from the raw documents, independently of the API's queries. */
    async function reference(driveId: string, field: string, direction: string): Promise<string[]> {
      const docs = await db.collection<ItemDoc>("items").find({ driveId: new ObjectId(driveId), trashed: false }).toArray();
      const coll = new Intl.Collator("en", { numeric: true, sensitivity: "accent" });
      const d = direction === "DESC" ? -1 : 1;
      const byId = (a: ItemDoc, b: ItemDoc) => a._id.toHexString().localeCompare(b._id.toHexString());
      const cmp = (a: ItemDoc, b: ItemDoc): number => {
        if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
        if (a.kind === "folder" && (field === "SIZE" || field === "TYPE")) return coll.compare(a.name, b.name) || byId(a, b);
        const primary =
          field === "NAME" ? coll.compare(a.name, b.name)
          : field === "MODIFIED" ? a.modifiedAt.getTime() - b.modifiedAt.getTime()
          : field === "SIZE" ? a.size! - b.size!
          : coll.compare(a.ext!, b.ext!) || coll.compare(a.name, b.name);
        return d * (primary || byId(a, b));
      };
      return docs.sort(cmp).map((x) => x._id.toHexString());
    }

    it("stops with a null cursor on the last page", async () => {
      const d = await personal("alice");
      await mkdir("alice", d, "Only");
      const page = await list("alice", d);
      expect(page.items).toHaveLength(1);
      expect(page.nextCursor).toBeNull();
    });

    it("rejects a cursor from another sort, a garbage cursor and a bad page size", async () => {
      const d = await personal("alice");
      for (let i = 0; i < 3; i++) await mkdir("alice", d, `F${i}`);
      const { nextCursor } = await list("alice", d, undefined, undefined, undefined, 1);
      expect(nextCursor).toBeTruthy();
      expect(errorCode(await c.as("alice", LIST, { d, a: nextCursor, s: { field: "SIZE" } }))).toBe("BAD_USER_INPUT");
      expect(errorCode(await c.as("alice", LIST, { d, a: "garbage" }))).toBe("BAD_USER_INPUT");
      expect(errorCode(await c.as("alice", LIST, { d, n: 0 }))).toBe("BAD_USER_INPUT");
      expect(errorCode(await c.as("alice", LIST, { d, n: 101 }))).toBe("BAD_USER_INPUT");
    });
  });
});
