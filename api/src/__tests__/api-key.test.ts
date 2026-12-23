import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { errorCode, testClient } from "../test/client.js";
import { startTestMongo } from "../test/mongo.js";

const DRIVES = `{ drives { id kind } }`;
const CREATE_DRIVE = `mutation ($n: String!) { createSharedDrive(name: $n) { id } }`;
const MKDIR = `mutation ($d: ID!, $p: ID, $n: String!) { createFolder(driveId: $d, parentId: $p, name: $n) { id } }`;
const LINK = `mutation ($id: ID!, $e: DateTime!) { createLink(itemId: $id, expiresAt: $e) { link { id } } }`;
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

/**
 * R54: a token exchanged from an API key (the MCP server, scripts) can organize but can't delete,
 * share, or touch public links, whatever the user's role.
 */
describe("API-key tokens (R53, R54)", () => {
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

  const key = { apiKey: true };

  it("is refused every mutation that deletes, shares or makes links, even for the owner", async () => {
    await c.ok("bob", DRIVES);
    const shared = (await c.ok("alice", CREATE_DRIVE, { n: "Family" })).createSharedDrive.id as string;
    const folder = (await c.ok("alice", MKDIR, { d: shared, n: "Photos" })).createFolder.id as string;
    const link = (await c.ok("alice", LINK, { id: folder, e: inDays(3) })).createLink.link.id as string;

    const blocked: [string, string, Record<string, unknown>][] = [
      ["trashItems", `mutation ($ids: [ID!]!) { trashItems(ids: $ids) }`, { ids: [folder] }],
      ["deleteForever", `mutation ($ids: [ID!]!) { deleteForever(ids: $ids) }`, { ids: [folder] }],
      ["deleteDrive", `mutation ($id: ID!) { deleteDrive(id: $id) }`, { id: shared }],
      ["setMember", `mutation ($d: ID!) { setMember(driveId: $d, user: { userId: "bob" }, role: VIEWER) { id } }`, { d: shared }],
      ["share", `mutation ($id: ID!) { share(itemId: $id, user: { userId: "bob" }, role: VIEWER) { role } }`, { id: folder }],
      ["createLink", LINK, { id: folder, e: inDays(3) }],
      ["revokeLink", `mutation ($id: ID!) { revokeLink(id: $id) { id } }`, { id: link }],
    ];
    for (const [name, query, vars] of blocked) {
      expect(errorCode(await c.as("alice", query, vars, key)), name).toBe("FORBIDDEN");
    }
    // Nothing changed.
    expect(await db.collection("items").countDocuments({ _id: new ObjectId(folder), trashed: false })).toBe(1);
    expect(await db.collection("links").countDocuments({ revokedAt: { $exists: true } })).toBe(0);
  });

  it("can organize: create folders, rename, move and edit details (R53)", async () => {
    const d = ((await c.ok("alice", DRIVES)).drives as { id: string; kind: string }[]).find((x) => x.kind === "PERSONAL")!.id;
    const ok = async (query: string, vars: Record<string, unknown>) => {
      const r = await c.as("alice", query, vars, key);
      expect(r.errors, query).toBeUndefined();
      return r.data!;
    };
    const a = (await ok(MKDIR, { d, n: "Inbox" })).createFolder.id as string;
    const b = (await ok(MKDIR, { d, n: "Sorted" })).createFolder.id as string;
    await ok(`mutation ($id: ID!) { renameItem(id: $id, name: "To sort") { name } }`, { id: a });
    await ok(`mutation ($d: ID!, $ids: [ID!]!, $p: ID) { moveItems(driveId: $d, ids: $ids, parentId: $p) { id } }`, { d, ids: [a], p: b });
    const meta = await ok(`mutation ($id: ID!) { updateMetadata(id: $id, input: { description: "Scans to file", tags: ["scans"] }) { description { value } } }`, { id: a });
    expect(meta.updateMetadata.description.value).toBe("Scans to file");
  });
});
