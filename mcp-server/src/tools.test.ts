import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";
import { ApiError, graphqlClient, type Gql } from "./api.js";
import { loadConfig } from "./config.js";
import { registerTools, TEXT_CHUNK } from "./tools.js";

const item = (over: Record<string, unknown> = {}) => ({
  id: "f1",
  kind: "FILE",
  name: "Report card.pdf",
  driveId: "d1",
  parentId: "p2",
  size: 2048,
  category: "pdf",
  modifiedAt: "2026-12-01T00:00:00.000Z",
  uploaderName: "Mom",
  drive: { name: "Family" },
  path: [{ name: "School" }, { name: "1994" }],
  description: { value: "Third grade report card", source: "AI" },
  tags: [
    { name: "school", source: "USER" },
    { name: "grades", source: "AI" },
  ],
  people: ["Clinton"],
  place: null,
  date: "1994-06",
  ...over,
});

/** A connected MCP client, with the server's GraphQL calls and text fetches faked. */
async function connect(gql: Gql, fetchText: typeof fetch = vi.fn()) {
  const server = new McpServer({ name: "clang-drive", version: "0.1.0" });
  registerTools(server, gql, fetchText);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { error: !!r.isError, text: r.content[0]!.text, json: () => JSON.parse(r.content[0]!.text) };
  };
  return { client, call };
}

describe("tools (R52–R54)", () => {
  it("offers reading and organizing, and nothing that deletes, shares or makes links", async () => {
    const { client } = await connect(vi.fn());
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["create_folder", "get_download_url", "get_file", "list_drives", "list_folder", "move_items", "recent_files", "rename_item", "search_files", "set_dont_read_contents", "update_metadata", "upload_files"].sort(),
    );
    for (const t of tools) expect(t.annotations?.destructiveHint ?? false, t.name).toBe(false);
  });

  it("searches with filters, and shows where each hit is and why it matched", async () => {
    const gql = vi.fn().mockResolvedValue({
      search: {
        hits: [{ score: 3, highlights: [{ field: "extractedText", parts: [{ text: "Reading: ", hit: false }, { text: "excellent", hit: true }] }], item: item() }],
        nextCursor: "c2",
      },
    });
    const { call } = await connect(gql as unknown as Gql);
    const out = (await call("search_files", { query: "excellent", drive_id: "d1", category: "pdf" })).json();
    expect(gql.mock.calls[0]![1]).toEqual({ q: "excellent", f: { driveId: "d1", category: "pdf" }, a: undefined });
    expect(out).toEqual({
      results: [
        {
          id: "f1",
          kind: "file",
          name: "Report card.pdf",
          drive_id: "d1",
          parent_id: "p2",
          location: "Family / School / 1994",
          size_bytes: 2048,
          category: "pdf",
          modified: "2026-12-01T00:00:00.000Z",
          uploaded_by: "Mom",
          description: "Third grade report card (AI suggestion)",
          tags: ["school", "grades (AI suggestion)"],
          people: ["Clinton"],
          date: "1994-06",
          matches: ["extractedText: …Reading: **excellent**…"],
        },
      ],
      next_cursor: "c2",
    });
  });

  it("reads a file's text in chunks, from storage and without the API token", async () => {
    const text = "a".repeat(TEXT_CHUNK) + "b".repeat(10);
    const gql = vi.fn().mockResolvedValue({
      item: { ...item(), mimeType: "application/pdf", createdAt: "2026-11-01T00:00:00.000Z", myRole: "EDITOR", textUrl: "https://s3.test/text?sig", contents: null, processing: { status: "DONE", ai: "DONE", error: null } },
    });
    const fetchText = vi.fn(async () => new Response(text)) as unknown as typeof fetch;
    const { call } = await connect(gql as unknown as Gql, fetchText);

    const first = (await call("get_file", { id: "f1" })).json();
    expect(fetchText).toHaveBeenCalledWith("https://s3.test/text?sig");
    expect(first.text).toHaveLength(TEXT_CHUNK);
    expect(first.text_range).toEqual({ start: 0, end: TEXT_CHUNK, total: TEXT_CHUNK + 10 });
    expect(first.next_text_offset).toBe(TEXT_CHUNK);
    const second = (await call("get_file", { id: "f1", text_offset: first.next_text_offset })).json();
    expect(second.text).toBe("bbbbbbbbbb");
    expect(second.next_text_offset).toBeNull();
  });

  it("tells a folder's contents, and says when a file has no text", async () => {
    const gql = vi
      .fn()
      .mockResolvedValueOnce({ item: { ...item({ kind: "FOLDER", name: "School", size: null }), mimeType: null, createdAt: "x", myRole: "VIEWER", textUrl: null, contents: { files: 12, bytes: 9000 }, processing: null } })
      .mockResolvedValueOnce({ item: { ...item(), mimeType: "image/jpeg", createdAt: "x", myRole: "VIEWER", textUrl: null, contents: null, processing: { status: "DONE", ai: "NONE", error: null } } });
    const { call } = await connect(gql as unknown as Gql);
    const folder = (await call("get_file", { id: "p2" })).json();
    expect(folder).toMatchObject({ kind: "folder", contents: { files: 12, bytes: 9000 } });
    expect(folder.text).toBeUndefined();
    expect((await call("get_file", { id: "f1" })).json()).toMatchObject({ text: null, text_note: expect.stringContaining("No text") });
  });

  it("says when a file's contents are private (R56)", async () => {
    const fetchText = vi.fn();
    const gql = vi.fn().mockResolvedValue({
      item: { ...item(), mimeType: "application/pdf", createdAt: "x", myRole: "EDITOR", textUrl: null, contentsPrivate: true, contents: null, processing: { status: "DONE", ai: "PRIVATE", error: null } },
    });
    const { call } = await connect(gql as unknown as Gql, fetchText as unknown as typeof fetch);
    expect((await call("get_file", { id: "f1" })).json()).toMatchObject({ text: null, text_note: expect.stringContaining("Don't read contents") });
    expect(fetchText).not.toHaveBeenCalled();
  });

  it("organizes through the API's mutations", async () => {
    const gql = vi.fn(async (query: string, _vars?: Record<string, unknown>) => {
      if (query.includes("moveItems")) return { moveItems: [item()] };
      if (query.includes("updateMetadata")) return { updateMetadata: item({ description: { value: "Report cards", source: "USER" } }) };
      if (query.includes("createFolder")) return { createFolder: item({ kind: "FOLDER", name: "Report cards" }) };
      return { renameItem: item({ name: "Grade 3.pdf" }) };
    });
    const { call } = await connect(gql as unknown as Gql);
    expect((await call("create_folder", { drive_id: "d1", parent_id: "p1", name: "Report cards" })).json().kind).toBe("folder");
    expect((await call("rename_item", { id: "f1", name: "Grade 3.pdf" })).json().name).toBe("Grade 3.pdf");
    await call("move_items", { drive_id: "d1", ids: ["f1"], parent_id: "p3" });
    expect(gql.mock.calls.at(-1)![1]).toEqual({ d: "d1", ids: ["f1"], p: "p3" });
    expect((await call("update_metadata", { id: "f1", description: "Report cards", tags: [] })).json().description).toBe("Report cards");
    expect(gql.mock.calls.at(-1)![1]).toEqual({ id: "f1", i: { description: "Report cards", tags: [] } });
  });

  it("turns on Don't read contents for items already uploaded, and never off (R56)", async () => {
    const gql = vi.fn(async (_query: string, vars?: Record<string, unknown>) => ({ setSkipContents: item({ id: vars!.id, contentsPrivate: true }) }));
    const { call } = await connect(gql as unknown as Gql);
    const done = (await call("set_dont_read_contents", { ids: ["f1", "f2"] })).json();
    expect(done.map((d: { id: string; dont_read_contents: boolean }) => [d.id, d.dont_read_contents])).toEqual([["f1", true], ["f2", true]]);
    for (const [query] of gql.mock.calls) expect(query).toContain("skip: true");
  });

  it("turns API errors into tool errors Claude can read", async () => {
    const { call } = await connect(vi.fn().mockRejectedValue(new ApiError("FORBIDDEN", "You can only view this drive.")) as unknown as Gql);
    expect(await call("rename_item", { id: "f1", name: "x" })).toMatchObject({ error: true, text: "FORBIDDEN: You can only view this drive." });
  });
});

describe("graphqlClient", () => {
  const config = loadConfig({ CLANG_AUTH_API_KEY: "ca_key_test", API_BASE_URL: "http://api.test/", AUTH_BASE_URL: "http://auth.test" });

  it("exchanges the key and posts GraphQL with the token", async () => {
    const fetchImpl = vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (String(input) === "http://auth.test/api/token") return Response.json({ token: "tok", expires_in: 900 });
      expect(String(input)).toBe("http://api.test/graphql");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer tok");
      expect(JSON.parse(String(init?.body))).toEqual({ query: "{ drives { id } }", variables: { a: 1 } });
      return Response.json({ data: { drives: [] } });
    }) as unknown as typeof fetch;
    expect(await graphqlClient(config, fetchImpl)("{ drives { id } }", { a: 1 })).toEqual({ drives: [] });
  });

  it("reports GraphQL errors with their code, and key problems with how to fix them", async () => {
    const api = (body: unknown, status = 200) =>
      vi.fn(async (input: string | URL) =>
        String(input).endsWith("/api/token") ? Response.json({ token: "tok", expires_in: 900 }) : Response.json(body, { status }),
      ) as unknown as typeof fetch;
    await expect(graphqlClient(config, api({ errors: [{ message: "API keys can't share.", extensions: { code: "FORBIDDEN" } }] }))("x")).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "API keys can't share.",
    });

    const rejected = vi.fn(async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    await expect(graphqlClient(config, rejected)("x")).rejects.toMatchObject({ code: "API_KEY_REJECTED", message: expect.stringContaining("http://auth.test/keys?app=drive") });
    await expect(graphqlClient(loadConfig({}), rejected)("x")).rejects.toMatchObject({ code: "API_KEY_MISSING" });
  });

  it("defaults to production", () => {
    expect(loadConfig({})).toEqual({ apiKey: undefined, apiBaseUrl: "https://api.drive.clintonlangosch.com", authBaseUrl: "https://auth.clintonlangosch.com" });
  });
});
