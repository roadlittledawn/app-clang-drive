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
});
