import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ItemDoc } from "../items/repository.js";
import type { ShareDoc } from "../shares/repository.js";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";

const DRIVES = `{ drives { id kind } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const SET = `mutation ($d: ID!, $u: ID!, $r: DriveRole) { setMember(driveId: $d, user: { userId: $u }, role: $r) { id } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id } }`;
const LIST = `query ($d: ID!, $f: ID) { folder(driveId: $d, id: $f) { myRole folder { id name parentId path { name } } drive { members { person { id } } } items { id name } } }`;
const SHARE = `mutation ($id: ID!, $u: PrincipalInput!, $r: ShareRole) { share(itemId: $id, user: $u, role: $r) { person { id } email pending role sharedBy { id } via { name } } }`;
const ITEM = `query ($id: ID!) { item(id: $id) { name parentId path { name } myRole drive { members { person { id } } } shares { person { id } email pending role via { name } } } }`;
const SHARED = `query ($a: String, $n: Int) { sharedWithMe(after: $a, first: $n) { entries { item { id name } role sharedBy { id name } sharedAt } nextCursor } }`;
const RENAME = `mutation ($id: ID!, $n: String!) { renameItem(id: $id, name: $n) { name } }`;
const MOVE = `mutation ($ids: [ID!]!, $d: ID!, $p: ID) { moveItems(ids: $ids, driveId: $d, parentId: $p) { id } }`;

describe("sharing (R28–R31, R35, N1)", () => {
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
  const mkdir = async (user: string, d: string, n: string, p?: string): Promise<string> => (await c.ok(user, MKDIR, { d, p, n })).createFolder.id;
  const share = (by: string, id: string, u: object, r: string | null) => c.as(by, SHARE, { id, u, r });
  const names = (r: { items: { name: string }[] }) => r.items.map((i) => i.name);

  /** Alice's My Files: Family / Photos / 1990s, plus a private sibling. Bob has signed in. */
  async function tree() {
    await c.ok("bob", DRIVES);
    const d = await personal("alice");
    const family = await mkdir("alice", d, "Family");
    const photos = await mkdir("alice", d, "Photos", family);
    const nineties = await mkdir("alice", d, "1990s", photos);
    const taxes = await mkdir("alice", d, "Taxes", family);
    return { d, family, photos, nineties, taxes };
  }

  describe("a folder share", () => {
    it("covers everything inside, including what's added later (R30)", async () => {
      const t = await tree();
      expect((await share("alice", t.photos, { userId: "bob" }, "VIEWER")).errors).toBeUndefined();
      const listed = (await c.ok("bob", LIST, { d: t.d, f: t.photos })).folder;
      expect(listed.myRole).toBe("VIEWER");
      expect(names(listed)).toEqual(["1990s"]);
      const later = await mkdir("alice", t.d, "Christmas", t.nineties);
      expect(names((await c.ok("bob", LIST, { d: t.d, f: t.nineties })).folder)).toEqual(["Christmas"]);
      expect((await c.ok("bob", ITEM, { id: later })).item.myRole).toBe("VIEWER");
    });

    it("shows nothing outside it: not the drive, the folders above, or siblings (R35)", async () => {
      const t = await tree();
      await share("alice", t.photos, { userId: "bob" }, "VIEWER");
      expect(errorCode(await c.as("bob", LIST, { d: t.d }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("bob", LIST, { d: t.d, f: t.family }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("bob", LIST, { d: t.d, f: t.taxes }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("bob", ITEM, { id: t.taxes }))).toBe("NOT_FOUND");
    });

    it("trims paths to start at the shared folder, and hides the drive's members", async () => {
      const t = await tree();
      await share("alice", t.photos, { userId: "bob" }, "VIEWER");
      const deep = await mkdir("alice", t.d, "Xmas", t.nineties);
      expect((await c.ok("bob", ITEM, { id: deep })).item).toMatchObject({ path: [{ name: "Photos" }, { name: "1990s" }], drive: { members: [] } });
      expect((await c.ok("bob", ITEM, { id: t.photos })).item).toMatchObject({ parentId: null, path: [] });
      expect((await c.ok("bob", LIST, { d: t.d, f: t.nineties })).folder.folder.path).toEqual([{ name: "Photos" }]);
      // Alice, in her own drive, still sees it all.
      expect((await c.ok("alice", ITEM, { id: deep })).item.path.map((p: { name: string }) => p.name)).toEqual(["Family", "Photos", "1990s"]);
    });

    it("lets a viewer look but not add or change", async () => {
      const t = await tree();
      await share("alice", t.photos, { userId: "bob" }, "VIEWER");
      expect(errorCode(await c.as("bob", MKDIR, { d: t.d, p: t.photos, n: "New" }))).toBe("FORBIDDEN");
      expect(errorCode(await c.as("bob", RENAME, { id: t.nineties, n: "Nineties" }))).toBe("FORBIDDEN");
    });

    it("lets an editor add, rename and move within it, but not out of it or re-share it", async () => {
      const t = await tree();
      await share("alice", t.photos, { userId: "bob" }, "EDITOR");
      const mine = await mkdir("bob", t.d, "Bob's", t.photos);
      expect((await c.ok("bob", RENAME, { id: t.nineties, n: "Nineties" })).renameItem.name).toBe("Nineties");
      expect((await c.ok("bob", MOVE, { ids: [t.nineties], d: t.d, p: mine })).moveItems).toHaveLength(1);
      expect(errorCode(await c.as("bob", MOVE, { ids: [t.nineties], d: t.d, p: t.taxes }))).toBe("NOT_FOUND");
      expect(errorCode(await c.as("bob", MOVE, { ids: [t.nineties], d: t.d, p: null }))).toBe("NOT_FOUND");
      await c.ok("carol", DRIVES);
      expect(errorCode(await share("bob", t.photos, { userId: "carol" }, "VIEWER"))).toBe("FORBIDDEN");
    });

    it("stops when revoked (R29)", async () => {
      const t = await tree();
      await share("alice", t.photos, { userId: "bob" }, "EDITOR");
      await share("alice", t.photos, { userId: "bob" }, "VIEWER");
      expect((await c.ok("bob", LIST, { d: t.d, f: t.photos })).folder.myRole).toBe("VIEWER");
      const r = await share("alice", t.photos, { userId: "bob" }, null);
      expect(r.data!.share).toEqual([]);
      expect(errorCode(await c.as("bob", LIST, { d: t.d, f: t.photos }))).toBe("NOT_FOUND");
      expect((await c.ok("bob", SHARED)).sharedWithMe.entries).toEqual([]);
    });
  });

  describe("who can share (R28)", () => {
    it("the owner of a My Files item, or a shared drive's managers, not its editors", async () => {
      await c.ok("bob", DRIVES);
      await c.ok("carol", DRIVES);
      const fam = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id;
      await c.ok("alice", SET, { d: fam, u: "bob", r: "EDITOR" });
      const f = await mkdir("alice", fam, "Letters");
      expect(errorCode(await share("bob", f, { userId: "carol" }, "VIEWER"))).toBe("FORBIDDEN");
      expect((await share("alice", f, { userId: "carol" }, "VIEWER")).errors).toBeUndefined();
      expect(errorCode(await share("mallory", f, { userId: "carol" }, "VIEWER"))).toBe("NOT_FOUND");
    });

    it("checks who it's shared with", async () => {
      const t = await tree();
      expect(errorCode(await share("alice", t.photos, { userId: "alice" }, "VIEWER"))).toBe("BAD_USER_INPUT");
      expect(errorCode(await share("alice", t.photos, { userId: "nobody" }, "VIEWER"))).toBe("BAD_USER_INPUT");
      expect(errorCode(await share("alice", t.photos, { userId: "bob", email: "bob@example.com" }, "VIEWER"))).toBe("BAD_USER_INPUT");
      expect(errorCode(await share("alice", t.photos, { email: "not an email" }, "VIEWER"))).toBe("BAD_USER_INPUT");
    });
  });

  describe("by email", () => {
    it("uses the account when the address is known", async () => {
      const t = await tree();
      const r = (await c.ok("alice", SHARE, { id: t.photos, u: { email: "Bob@Example.com" }, r: "VIEWER" })).share;
      expect(r).toEqual([{ person: { id: "bob" }, email: null, pending: false, role: "VIEWER", sharedBy: { id: "alice" }, via: null }]);
    });

    it("waits for someone who hasn't signed in, then becomes theirs (R3)", async () => {
      const t = await tree();
      const r = (await c.ok("alice", SHARE, { id: t.photos, u: { email: "dave@example.com" }, r: "EDITOR" })).share;
      expect(r).toEqual([{ person: null, email: "dave@example.com", pending: true, role: "EDITOR", sharedBy: { id: "alice" }, via: null }]);
      // Dave's first request records him and claims the share.
      const shared = (await c.ok("dave", SHARED)).sharedWithMe.entries;
      expect(shared.map((e: { item: { name: string }; role: string }) => [e.item.name, e.role])).toEqual([["Photos", "EDITOR"]]);
      const doc = await db.collection<ShareDoc>("shares").findOne({ itemId: new ObjectId(t.photos) });
      expect(doc).toMatchObject({ granteeUserId: "dave" });
      expect(doc).not.toHaveProperty("granteeEmail");
    });
  });

  describe("who has access (R23)", () => {
    it("lists shares on the item and the folders above it, pending addresses only for sharers", async () => {
      const t = await tree();
      await share("alice", t.photos, { userId: "bob" }, "VIEWER");
      await share("alice", t.nineties, { email: "erin@example.com" }, "VIEWER");
      const forAlice = (await c.ok("alice", ITEM, { id: t.nineties })).item.shares;
      expect(forAlice).toEqual([
        { person: { id: "bob" }, email: null, pending: false, role: "VIEWER", via: { name: "Photos" } },
        { person: null, email: "erin@example.com", pending: true, role: "VIEWER", via: null },
      ]);
      const forBob = (await c.ok("bob", ITEM, { id: t.nineties })).item.shares;
      expect(forBob).toEqual([{ person: { id: "bob" }, email: null, pending: false, role: "VIEWER", via: { name: "Photos" } }]);
    });
  });

  describe("sharedWithMe (R31)", () => {
    it("lists shares newest first with who shared them, skipping the trash, page by page", async () => {
      const t = await tree();
      await share("alice", t.photos, { userId: "bob" }, "VIEWER");
      await share("alice", t.taxes, { userId: "bob" }, "EDITOR");
      await share("alice", t.family, { userId: "bob" }, "VIEWER");
      await db.collection<ItemDoc>("items").updateOne({ _id: new ObjectId(t.taxes) }, { $set: { trashed: true } });
      const first = (await c.ok("bob", SHARED, { n: 1 })).sharedWithMe;
      expect(first.entries.map((e: { item: { name: string } }) => e.item.name)).toEqual(["Family"]);
      expect(first.entries[0].sharedBy).toEqual({ id: "alice", name: "Alice" });
      const rest = (await c.ok("bob", SHARED, { n: 5, a: first.nextCursor })).sharedWithMe;
      expect(rest.entries.map((e: { item: { name: string } }) => e.item.name)).toEqual(["Photos"]);
      expect(rest.nextCursor).toBeNull();
    });
  });
});
