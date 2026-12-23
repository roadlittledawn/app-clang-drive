import type { Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestMongo } from "../test/mongo.js";
import { DrivesRepository, PERSONAL_DRIVE_NAME, type DriveDoc } from "./repository.js";

describe("DrivesRepository", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;

  beforeAll(async () => {
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });
  beforeEach(async () => {
    db = await mongo.freshDb();
  });

  const repo = () => new DrivesRepository(async () => db);

  it("creates the personal drive on first call and reuses it afterwards", async () => {
    const r = repo();
    const id = await r.ensurePersonal("alice");
    expect(await r.ensurePersonal("alice")).toEqual(id);
    const doc = await db.collection<DriveDoc>("drives").findOne({ _id: id });
    expect(doc).toMatchObject({ kind: "personal", ownerId: "alice", name: PERSONAL_DRIVE_NAME, bytesUsed: 0 });
  });

  it("creates exactly one personal drive under concurrent first requests", async () => {
    // Separate repository instances, as if 25 Lambda containers got the user's first requests at once.
    const ids = await Promise.all(Array.from({ length: 25 }, () => repo().ensurePersonal("alice")));
    expect(new Set(ids.map(String)).size).toBe(1);
    expect(await db.collection("drives").countDocuments({ ownerId: "alice", kind: "personal" })).toBe(1);
  });

  it("refuses a second personal drive at the index level", async () => {
    await repo().ensurePersonal("alice");
    await expect(
      db.collection("drives").insertOne({ kind: "personal", ownerId: "alice", name: "x" }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it("lists the personal drive first, then member shared drives by name, without deleted ones", async () => {
    const r = repo();
    await r.ensurePersonal("alice");
    await r.ensurePersonal("bob");
    const now = new Date();
    const member = (userId: string) => ({ userId, role: "editor" as const, addedAt: now, addedBy: "x" });
    await db.collection("drives").insertMany([
      { kind: "shared", name: "Recipes", members: [member("alice")], bytesUsed: 0, createdBy: "x", createdAt: now },
      { kind: "shared", name: "Family", members: [member("alice"), member("bob")], bytesUsed: 0, createdBy: "x", createdAt: now },
      { kind: "shared", name: "Bob only", members: [member("bob")], bytesUsed: 0, createdBy: "x", createdAt: now },
      { kind: "shared", name: "Old", members: [member("alice")], bytesUsed: 0, createdBy: "x", createdAt: now, deletedAt: now },
    ]);
    const names = (await r.listForUser("alice")).map((d) => d.name);
    expect(names).toEqual([PERSONAL_DRIVE_NAME, "Family", "Recipes"]);
  });

  it("finds by id and treats malformed ids as not found", async () => {
    const r = repo();
    const id = await r.ensurePersonal("alice");
    expect((await r.findById(id.toHexString()))?.ownerId).toBe("alice");
    expect(await r.findById("not-an-id")).toBeNull();
  });

  describe("membership guards", () => {
    async function sharedWith(...members: [string, "manager" | "editor" | "viewer"][]) {
      const r = repo();
      const d = await r.createShared("Family", members[0]![0]);
      for (const [u, role] of members.slice(1)) {
        await r.addMember(d._id, { userId: u, role, addedAt: new Date(), addedBy: members[0]![0] });
      }
      return d._id;
    }
    const managers = async () =>
      ((await db.collection<DriveDoc>("drives").findOne({ kind: "shared" }))!.members ?? []).filter((m) => m.role === "manager");

    it("refuses to demote or remove the last manager", async () => {
      const id = await sharedWith(["alice", "manager"], ["bob", "editor"]);
      expect(await repo().setMemberRole(id, "alice", "editor")).toBe("last_manager");
      expect(await repo().removeMember(id, "alice")).toBe("last_manager");
      expect(await managers()).toHaveLength(1);
    });

    it("lets exactly one of two concurrent demotions through (no read-then-write gap)", async () => {
      for (let i = 0; i < 10; i++) {
        db = await mongo.freshDb();
        const id = await sharedWith(["alice", "manager"], ["bob", "manager"]);
        const results = await Promise.all([repo().setMemberRole(id, "alice", "viewer"), repo().removeMember(id, "bob")]);
        expect(results.slice().sort()).toEqual(["last_manager", "ok"]);
        expect(await managers()).toHaveLength(1);
      }
      // Ten fresh databases (each building its indexes): slow when the whole suite shares the machine.
    }, 20_000);

    it("reports not_member, already_member and gone", async () => {
      const id = await sharedWith(["alice", "manager"], ["bob", "viewer"]);
      expect(await repo().setMemberRole(id, "carol", "viewer")).toBe("not_member");
      expect(await repo().addMember(id, { userId: "bob", role: "editor", addedAt: new Date(), addedBy: "alice" })).toBe(
        "already_member",
      );
      await db.collection("drives").updateOne({ _id: id }, { $set: { deletedAt: new Date() } });
      expect(await repo().setMemberRole(id, "bob", "editor")).toBe("gone");
    });

    it("resolves pending invites once, and only for live drives", async () => {
      const r = repo();
      const id = await sharedWith(["alice", "manager"]);
      const gone = await sharedWith(["alice", "manager"]);
      const invite = { email: "dave@example.com", role: "editor" as const, addedAt: new Date(), addedBy: "alice" };
      await r.upsertPending(id, invite);
      await r.upsertPending(gone, invite);
      await db.collection("drives").updateOne({ _id: gone }, { $set: { deletedAt: new Date() } });
      expect(await r.resolvePending("dave", "dave@example.com")).toBe(1);
      expect(await r.resolvePending("dave", "dave@example.com")).toBe(0);
      const doc = await r.findById(id);
      expect(doc!.members!.map((m) => [m.userId, m.role])).toEqual([["alice", "manager"], ["dave", "editor"]]);
      expect(doc!.pendingMembers).toEqual([]);
    });
  });
});
