import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { loadConfig } from "../config.js";
import { startTestMongo } from "../test/mongo.js";
import { createTestAuth, TEST_ISSUER } from "../test/tokens.js";

const ORIGIN = "https://drive.clintonlangosch.com";

// GraphQL responses are dynamic JSON; the assertions check their shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Result = { data?: Record<string, any> | null; errors?: { message: string; extensions?: { code?: string; reason?: string } }[] };

describe("shared drives and membership", () => {
  let auth: Awaited<ReturnType<typeof createTestAuth>>;
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  let app: FastifyInstance;

  beforeAll(async () => {
    auth = await createTestAuth();
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });
  // A fresh database and app (so the users-directory throttle starts empty) for every test.
  beforeEach(async () => {
    db = await mongo.freshDb();
    app = await buildApp({
      config: loadConfig({ CORS_ORIGINS: ORIGIN, AUTH_ISSUER: TEST_ISSUER }),
      authKeys: auth.keys,
      db: async () => db,
    });
    return () => app.close();
  });

  async function as(
    user: string,
    query: string,
    variables?: Record<string, unknown>,
    opts: { admin?: boolean; apiKey?: boolean } = {},
  ): Promise<Result> {
    const token = await auth.sign(
      {
        email: `${user}@example.com`,
        name: user[0]!.toUpperCase() + user.slice(1),
        apps: { drive: opts.admin ? ["admin"] : ["user"] },
        ...(opts.apiKey ? { amr: ["api_key"] } : {}),
      },
      { sub: user },
    );
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      headers: { "content-type": "application/json", cookie: `ca_access=${token}`, origin: ORIGIN },
      payload: JSON.stringify({ query, variables }),
    });
    return res.json() as Result;
  }

  const FIELDS = "id name kind myRole members { person { id email name } role } pendingMembers { email role }";
  const CREATE = `mutation ($name: String!) { createSharedDrive(name: $name) { ${FIELDS} } }`;
  const RENAME = `mutation ($id: ID!, $name: String!) { renameDrive(id: $id, name: $name) { ${FIELDS} } }`;
  const SET = `mutation ($d: ID!, $u: PrincipalInput!, $r: DriveRole) { setMember(driveId: $d, user: $u, role: $r) { ${FIELDS} } }`;
  const DRIVES = `{ drives { ${FIELDS} } }`;

  const code = (r: Result) => r.errors?.[0]?.extensions?.code;
  const ok = (r: Result) => {
    expect(r.errors).toBeUndefined();
    return r.data!;
  };
  const roles = (d: { members: { person: { id: string }; role: string }[] }) =>
    Object.fromEntries(d.members.map((m) => [m.person.id, m.role]));

  /** Signs the users in once (so they're in the directory), then creates "Family" managed by alice. */
  async function family(...others: [string, "MANAGER" | "EDITOR" | "VIEWER"][]): Promise<string> {
    for (const [u] of others) await as(u, DRIVES);
    const id = ok(await as("alice", CREATE, { name: "Family" })).createSharedDrive.id as string;
    for (const [u, r] of others) ok(await as("alice", SET, { d: id, u: { userId: u }, r }));
    return id;
  }

  describe("createSharedDrive and renameDrive", () => {
    it("makes the creator the first manager (R5, R6)", async () => {
      const d = ok(await as("alice", CREATE, { name: "  Family  " })).createSharedDrive;
      expect(d).toMatchObject({ name: "Family", kind: "SHARED", myRole: "MANAGER" });
      expect(d.members).toEqual([{ person: { id: "alice", email: "alice@example.com", name: "Alice" }, role: "MANAGER" }]);
      const list = ok(await as("alice", DRIVES)).drives.map((x: { name: string }) => x.name);
      expect(list).toEqual(["My Files", "Family"]);
    });

    it("rejects an empty or overlong name", async () => {
      expect(code(await as("alice", CREATE, { name: "   " }))).toBe("BAD_USER_INPUT");
      expect(code(await as("alice", CREATE, { name: "x".repeat(101) }))).toBe("BAD_USER_INPUT");
    });

    it("lets a manager rename, forbids an editor, hides it from outsiders (R8)", async () => {
      const id = await family(["bob", "EDITOR"]);
      expect(ok(await as("alice", RENAME, { id, name: "The Langosches" })).renameDrive.name).toBe("The Langosches");
      expect(code(await as("bob", RENAME, { id, name: "Mine now" }))).toBe("FORBIDDEN");
      expect(code(await as("mallory", RENAME, { id, name: "Mine now" }))).toBe("NOT_FOUND");
    });

    it("refuses to rename a personal drive", async () => {
      const mine = ok(await as("alice", DRIVES)).drives[0].id;
      expect(code(await as("alice", RENAME, { id: mine, name: "Stuff" }))).toBe("BAD_USER_INPUT");
    });
  });

  describe("setMember (R7)", () => {
    it("adds, changes and removes members", async () => {
      const id = await family(["bob", "VIEWER"]);
      let d = ok(await as("alice", SET, { d: id, u: { userId: "bob" }, r: "EDITOR" })).setMember;
      expect(roles(d)).toEqual({ alice: "MANAGER", bob: "EDITOR" });
      d = ok(await as("alice", SET, { d: id, u: { userId: "bob" }, r: null })).setMember;
      expect(roles(d)).toEqual({ alice: "MANAGER" });
      const bobs = ok(await as("bob", DRIVES)).drives.map((x: { name: string }) => x.name);
      expect(bobs).toEqual(["My Files"]);
    });

    it("gives the new member the drive with their role", async () => {
      const id = await family(["bob", "VIEWER"]);
      const bobs = ok(await as("bob", DRIVES)).drives;
      expect(bobs.map((x: { id: string; myRole: string }) => [x.id, x.myRole])).toContainEqual([id, "VIEWER"]);
    });

    it("adds a signed-in user by email directly, not as pending", async () => {
      const id = await family();
      await as("bob", DRIVES);
      const d = ok(await as("alice", SET, { d: id, u: { email: "Bob@Example.com" }, r: "VIEWER" })).setMember;
      expect(roles(d)).toEqual({ alice: "MANAGER", bob: "VIEWER" });
      expect(d.pendingMembers).toEqual([]);
    });

    it("forbids a non-manager from adding or changing members", async () => {
      const id = await family(["bob", "EDITOR"], ["carol", "VIEWER"]);
      await as("dave", DRIVES);
      expect(code(await as("bob", SET, { d: id, u: { userId: "dave" }, r: "VIEWER" }))).toBe("FORBIDDEN");
      expect(code(await as("bob", SET, { d: id, u: { userId: "carol" }, r: "EDITOR" }))).toBe("FORBIDDEN");
      expect(code(await as("bob", SET, { d: id, u: { userId: "bob" }, r: "MANAGER" }))).toBe("FORBIDDEN");
      expect(code(await as("dave", SET, { d: id, u: { userId: "dave" }, r: "VIEWER" }))).toBe("NOT_FOUND");
    });

    it("lets any member leave", async () => {
      const id = await family(["bob", "VIEWER"]);
      const d = ok(await as("bob", SET, { d: id, u: { userId: "bob" }, r: null })).setMember;
      expect(d.myRole).toBe("NONE");
      expect(roles(d)).toEqual({ alice: "MANAGER" });
    });

    it("validates the principal", async () => {
      const id = await family();
      expect(code(await as("alice", SET, { d: id, u: {}, r: "VIEWER" }))).toBe("BAD_USER_INPUT");
      expect(code(await as("alice", SET, { d: id, u: { userId: "x", email: "x@y.z" }, r: "VIEWER" }))).toBe("BAD_USER_INPUT");
      expect(code(await as("alice", SET, { d: id, u: { email: "not-an-email" }, r: "VIEWER" }))).toBe("BAD_USER_INPUT");
      expect(code(await as("alice", SET, { d: id, u: { userId: "ghost" }, r: "VIEWER" }))).toBe("BAD_USER_INPUT");
    });

    it("refuses members on a personal drive", async () => {
      const mine = ok(await as("alice", DRIVES)).drives[0].id;
      await as("bob", DRIVES);
      expect(code(await as("alice", SET, { d: mine, u: { userId: "bob" }, r: "VIEWER" }))).toBe("BAD_USER_INPUT");
    });

    it("refuses API-key callers (R54)", async () => {
      const id = await family(["bob", "VIEWER"]);
      const r = await as("alice", SET, { d: id, u: { userId: "bob" }, r: "EDITOR" }, { apiKey: true });
      expect(code(r)).toBe("FORBIDDEN");
    });
  });

  describe("the last-manager rule (R10)", () => {
    it("stops the last manager leaving, being demoted or being removed, and says why", async () => {
      const id = await family(["bob", "EDITOR"]);
      for (const r of [null, "EDITOR", "VIEWER"]) {
        const res = await as("alice", SET, { d: id, u: { userId: "alice" }, r });
        expect(code(res)).toBe("CONFLICT");
        expect(res.errors![0]!.extensions!.reason).toBe("LAST_MANAGER");
        expect(res.errors![0]!.message).toMatch(/at least one manager/);
      }
      const d = ok(await as("alice", DRIVES)).drives.find((x: { id: string }) => x.id === id);
      expect(roles(d)).toEqual({ alice: "MANAGER", bob: "EDITOR" });
    });

    it("allows it once there is another manager", async () => {
      const id = await family(["bob", "MANAGER"]);
      const d = ok(await as("alice", SET, { d: id, u: { userId: "alice" }, r: null })).setMember;
      expect(roles(d)).toEqual({ bob: "MANAGER" });
    });

    it("keeps a manager when two managers demote each other at the same moment", async () => {
      const id = await family(["bob", "MANAGER"]);
      const [a, b] = await Promise.all([
        as("alice", SET, { d: id, u: { userId: "bob" }, r: "VIEWER" }),
        as("bob", SET, { d: id, u: { userId: "alice" }, r: "VIEWER" }),
      ]);
      const outcomes = [a, b].map((r) => (r.errors ? code(r) : "ok"));
      // The second one is refused, by the atomic guard (CONFLICT) or, if its read came after the
      // first write, because its caller is no longer a manager (FORBIDDEN). Never both.
      expect(outcomes.filter((o) => o === "ok")).toHaveLength(1);
      expect(outcomes.filter((o) => o !== "ok")[0]).toMatch(/^(CONFLICT|FORBIDDEN)$/);
      const doc = await db.collection("drives").findOne({ name: "Family" });
      const managers = (doc!.members as { role: string }[]).filter((m) => m.role === "manager");
      expect(managers).toHaveLength(1);
    });
  });

  describe("admin override (R11)", () => {
    it("lets an app admin make an existing member a manager without being a member", async () => {
      const id = await family(["bob", "VIEWER"]);
      const d = ok(await as("root", SET, { d: id, u: { userId: "bob" }, r: "MANAGER" }, { admin: true })).setMember;
      expect(d.myRole).toBe("NONE");
      expect(roles(d)).toEqual({ alice: "MANAGER", bob: "MANAGER" });
    });

    it("gives an admin nothing else", async () => {
      const id = await family(["bob", "MANAGER"]);
      await as("carol", DRIVES);
      const admin = { admin: true };
      expect(code(await as("root", SET, { d: id, u: { userId: "bob" }, r: "VIEWER" }, admin))).toBe("FORBIDDEN");
      expect(code(await as("root", SET, { d: id, u: { userId: "bob" }, r: null }, admin))).toBe("FORBIDDEN");
      expect(code(await as("root", SET, { d: id, u: { userId: "carol" }, r: "MANAGER" }, admin))).toBe("FORBIDDEN");
      expect(code(await as("root", RENAME, { id, name: "x" }, admin))).toBe("NOT_FOUND");
      const drive = await as("root", `query ($id: ID!) { drive(id: $id) { id } }`, { id }, admin);
      expect(drive.data!.drive).toBeNull();
    });
  });

  describe("pending members", () => {
    it("invites someone who hasn't signed in, and they join on first sign-in", async () => {
      const id = await family(["bob", "EDITOR"]);
      const d = ok(await as("alice", SET, { d: id, u: { email: "Dave@Example.com" }, r: "EDITOR" })).setMember;
      expect(d.pendingMembers).toEqual([{ email: "dave@example.com", role: "EDITOR" }]);
      expect(roles(d)).toEqual({ alice: "MANAGER", bob: "EDITOR" });

      // Only managers see pending invites.
      const asBob = ok(await as("bob", DRIVES)).drives.find((x: { id: string }) => x.id === id);
      expect(asBob.pendingMembers).toEqual([]);

      const daves = ok(await as("dave", DRIVES)).drives;
      expect(daves.map((x: { id: string; myRole: string }) => [x.id, x.myRole])).toContainEqual([id, "EDITOR"]);
      const after = ok(await as("alice", DRIVES)).drives.find((x: { id: string }) => x.id === id);
      expect(after.pendingMembers).toEqual([]);
      expect(roles(after)).toEqual({ alice: "MANAGER", bob: "EDITOR", dave: "EDITOR" });
    });

    it("changes and cancels a pending invite", async () => {
      const id = await family();
      ok(await as("alice", SET, { d: id, u: { email: "dave@example.com" }, r: "VIEWER" }));
      let d = ok(await as("alice", SET, { d: id, u: { email: "dave@example.com" }, r: "MANAGER" })).setMember;
      expect(d.pendingMembers).toEqual([{ email: "dave@example.com", role: "MANAGER" }]);
      d = ok(await as("alice", SET, { d: id, u: { email: "dave@example.com" }, r: null })).setMember;
      expect(d.pendingMembers).toEqual([]);
      const daves = ok(await as("dave", DRIVES)).drives.map((x: { id: string }) => x.id);
      expect(daves).not.toContain(id);
    });

    it("forbids a non-manager from inviting", async () => {
      const id = await family(["bob", "EDITOR"]);
      expect(code(await as("bob", SET, { d: id, u: { email: "dave@example.com" }, r: "VIEWER" }))).toBe("FORBIDDEN");
    });
  });
});
