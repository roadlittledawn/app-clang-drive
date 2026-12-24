import type { Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";

describe("users query", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  let c: Awaited<ReturnType<typeof testClient>>;

  beforeAll(async () => {
    mongo = await startTestMongo();
    db = await mongo.freshDb();
    c = await testClient(db);
  });
  afterAll(async () => {
    await c.close();
    await mongo.stop();
  });

  it("lists people who have signed in, matching name or email", async () => {
    for (const u of ["alice", "bob", "barbara"]) await c.ok(u, "{ me { id } }");
    const all = (await c.ok("alice", "{ users { id name email } }")).users;
    expect(all.map((u: { id: string }) => u.id)).toEqual(["alice", "barbara", "bob"]);
    const b = (await c.ok("alice", `query ($q: String) { users(q: $q) { id } }`, { q: "BAR" })).users;
    expect(b).toEqual([{ id: "barbara" }]);
    const byEmail = (await c.ok("alice", `query ($q: String) { users(q: $q) { id email } }`, { q: "bob@" })).users;
    expect(byEmail).toEqual([{ id: "bob", email: "bob@example.com" }]);
  });
});
