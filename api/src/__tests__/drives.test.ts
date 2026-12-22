import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { loadConfig } from "../config.js";
import { createTestAuth, TEST_ISSUER } from "../test/tokens.js";
import { startTestMongo } from "../test/mongo.js";

const ORIGIN = "https://drive.clintonlangosch.com";

describe("drives and drive queries", () => {
  let app: FastifyInstance;
  let auth: Awaited<ReturnType<typeof createTestAuth>>;
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;

  beforeAll(async () => {
    auth = await createTestAuth();
    mongo = await startTestMongo();
    db = await mongo.freshDb();
    app = await buildApp({
      config: loadConfig({ CORS_ORIGINS: ORIGIN, AUTH_ISSUER: TEST_ISSUER }),
      authKeys: auth.keys,
      db: async () => db,
    });
  });
  afterAll(async () => {
    await app.close();
    await mongo.stop();
  });

  async function gql(user: string, query: string, variables?: Record<string, unknown>) {
    const token = await auth.sign({ email: `${user}@example.com` }, { sub: user });
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      headers: { "content-type": "application/json", cookie: `ca_access=${token}`, origin: ORIGIN },
      payload: JSON.stringify({ query, variables }),
    });
    return res.json() as { data?: Record<string, unknown>; errors?: { message: string }[] };
  }

  const DRIVES = "{ drives { id kind name myRole bytesUsed createdAt } }";
  const DRIVE = "query ($id: ID!) { drive(id: $id) { id name kind myRole } }";

  it("creates the caller's personal drive on first request", async () => {
    const res = await gql("alice", DRIVES);
    expect(res.errors).toBeUndefined();
    const drives = res.data!.drives as { kind: string; name: string; myRole: string; createdAt: string }[];
    expect(drives).toHaveLength(1);
    expect(drives[0]).toMatchObject({ kind: "PERSONAL", name: "My Files", myRole: "OWNER", bytesUsed: 0 });
    expect(new Date(drives[0]!.createdAt).toISOString()).toBe(drives[0]!.createdAt);
  });

  it("returns the same personal drive on later requests", async () => {
    const a = (await gql("alice", DRIVES)).data!.drives as { id: string }[];
    const b = (await gql("alice", DRIVES)).data!.drives as { id: string }[];
    expect(b[0]!.id).toBe(a[0]!.id);
    expect(await db.collection("drives").countDocuments({ ownerId: "alice" })).toBe(1);
  });

  it("includes shared drives the caller is a member of, with their role", async () => {
    const now = new Date();
    const { insertedId } = await db.collection("drives").insertOne({
      kind: "shared",
      name: "Family",
      members: [
        { userId: "alice", role: "manager", addedAt: now, addedBy: "alice" },
        { userId: "bob", role: "viewer", addedAt: now, addedBy: "alice" },
      ],
      bytesUsed: 0,
      createdBy: "alice",
      createdAt: now,
    });
    const bobs = (await gql("bob", DRIVES)).data!.drives as { id: string; kind: string; myRole: string }[];
    expect(bobs.map((d) => [d.kind, d.myRole])).toEqual([
      ["PERSONAL", "OWNER"],
      ["SHARED", "VIEWER"],
    ]);
    const one = await gql("alice", DRIVE, { id: insertedId.toHexString() });
    expect(one.data!.drive).toMatchObject({ name: "Family", kind: "SHARED", myRole: "MANAGER" });
  });

  it("returns null for someone else's drive, a missing drive or a malformed id", async () => {
    const alicePersonal = ((await gql("alice", DRIVES)).data!.drives as { id: string; kind: string }[]).find(
      (d) => d.kind === "PERSONAL",
    )!;
    expect((await gql("carol", DRIVE, { id: alicePersonal.id })).data!.drive).toBeNull();
    expect((await gql("carol", DRIVE, { id: "0123456789abcdef01234567" })).data!.drive).toBeNull();
    expect((await gql("carol", DRIVE, { id: "nope" })).data!.drive).toBeNull();
  });

  it("returns null for a deleted drive", async () => {
    const now = new Date();
    const { insertedId } = await db.collection("drives").insertOne({
      kind: "shared",
      name: "Gone",
      members: [{ userId: "alice", role: "manager", addedAt: now, addedBy: "alice" }],
      bytesUsed: 0,
      createdBy: "alice",
      createdAt: now,
      deletedAt: now,
    });
    expect((await gql("alice", DRIVE, { id: insertedId.toHexString() })).data!.drive).toBeNull();
  });
});
