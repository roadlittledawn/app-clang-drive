import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AuthContext } from "../auth/context.js";
import { UsersRepository, type UserDoc } from "./repository.js";

const auth: AuthContext = {
  userId: "u1",
  email: "Me@Example.com",
  name: "Me",
  roles: ["user"],
  isAdmin: false,
  viaApiKey: false,
  via: "cookie",
};

describe("UsersRepository", () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let db: Db;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = await MongoClient.connect(mongod.getUri());
  });

  afterAll(async () => {
    await client.close();
    await mongod.stop();
  });

  beforeEach(async () => {
    db = client.db(`t${crypto.randomUUID().slice(0, 8)}`);
  });

  it("creates a user on first sight with a lowercased email", async () => {
    const repo = new UsersRepository(async () => db);
    await repo.recordSeen(auth);
    const doc = await repo.findById("u1");
    expect(doc).toMatchObject({ _id: "u1", email: "me@example.com", name: "Me", roles: ["user"] });
    expect(doc?.firstSeenAt).toBeInstanceOf(Date);
  });

  it("refreshes roles after the throttle window, keeping firstSeenAt", async () => {
    let now = new Date("2026-01-01T00:00:00Z");
    const repo = new UsersRepository(async () => db, () => now);
    await repo.recordSeen(auth);
    now = new Date("2026-01-01T02:00:00Z");
    await repo.recordSeen({ ...auth, roles: ["admin"] });
    const doc = await repo.findById("u1");
    expect(doc?.roles).toEqual(["admin"]);
    expect(doc?.firstSeenAt.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(doc?.lastSeenAt.toISOString()).toBe("2026-01-01T02:00:00.000Z");
  });

  it("writes at most once an hour per user", async () => {
    let now = new Date("2026-01-01T00:00:00Z");
    const repo = new UsersRepository(async () => db, () => now);
    await repo.recordSeen(auth);
    now = new Date("2026-01-01T00:30:00Z");
    await repo.recordSeen({ ...auth, roles: ["admin"] });
    expect((await repo.findById("u1"))?.roles).toEqual(["user"]);
  });

  describe("search", () => {
    beforeEach(async () => {
      const now = new Date();
      await db.collection<UserDoc>("users").insertMany([
        { _id: "u1", email: "clinton@example.com", name: "Clinton Langosch", roles: [], firstSeenAt: now, lastSeenAt: now },
        { _id: "u2", email: "mom@example.com", name: "Mom", roles: [], firstSeenAt: now, lastSeenAt: now },
        { _id: "u3", email: "dad.l@example.com", name: "dad", roles: [], firstSeenAt: now, lastSeenAt: now },
        { _id: "u4", email: "a+b@example.com", name: null, roles: [], firstSeenAt: now, lastSeenAt: now },
      ]);
    });
    const ids = async (q?: string) => (await new UsersRepository(async () => db).search(q)).map((u) => u._id);

    it("matches name or email anywhere, ignoring case, sorted by name", async () => {
      expect(await ids("LANG")).toEqual(["u1"]);
      expect(await ids("mom@")).toEqual(["u2"]);
      expect(await ids("example")).toEqual(["u4", "u1", "u3", "u2"]);
    });

    it("treats regex characters literally", async () => {
      expect(await ids("a+b")).toEqual(["u4"]);
      expect(await ids(".*")).toEqual([]);
    });

    it("lists everyone without a query, up to the limit", async () => {
      expect(await ids()).toHaveLength(4);
      expect(await new UsersRepository(async () => db).search(undefined, 2)).toHaveLength(2);
    });
  });
});
