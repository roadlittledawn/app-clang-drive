import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AuthContext } from "../auth/context.js";
import { UsersRepository } from "./repository.js";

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
});
