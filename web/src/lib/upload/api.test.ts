import { readFileSync } from "node:fs";
import { buildSchema, getVariableValues, parse, validate, type OperationDefinitionNode } from "graphql";
import { describe, expect, it, vi } from "vitest";

// Every request the upload makes, answered with just enough to carry on.
const calls = vi.hoisted(() => [] as { query: string; variables: Record<string, unknown> }[]);
vi.mock("@/lib/api/graphql", async (orig) => ({
  ...(await orig<object>()),
  gql: vi.fn(async (doc: unknown, variables: Record<string, unknown>) => {
    const query = String(doc);
    calls.push({ query, variables });
    const item = { id: "i1", name: "big.bin" };
    if (query.includes("beginUpload")) return { beginUpload: { item, method: "MULTIPART", url: null, contentType: "text/plain", partSize: 16 * 1024 ** 2, partCount: 5 } };
    if (query.includes("signParts")) return { signParts: (variables.partNumbers as number[]).map((partNumber) => ({ partNumber, url: `u${partNumber}` })) };
    if (query.includes("completeUpload")) return { completeUpload: item };
    return { abortUpload: true };
  }),
}));

const { graphqlUploadApi } = await import("./api");
const { FileUpload } = await import("./engine");

const schema = buildSchema(readFileSync(new URL("../../../../api/schema.graphql", import.meta.url), "utf8"));

/** What the API would answer before running anything: query or variable errors. */
function check(query: string, variables: Record<string, unknown>): string[] {
  const doc = parse(query);
  const errors = validate(schema, doc).map((e) => e.message);
  const op = doc.definitions.find((d): d is OperationDefinitionNode => d.kind === "OperationDefinition")!;
  const vars = getVariableValues(schema, op.variableDefinitions ?? [], variables);
  return [...errors, ...(vars.errors ?? []).map((e) => e.message)];
}

describe("upload requests match the API's schema", () => {
  it("for a whole multipart upload, then a cancel", async () => {
    calls.length = 0;
    const size = 70 * 1024 ** 2;
    const file = { name: "big.bin", size, type: "", slice: (a: number, b: number) => ({ size: b - a }) as Blob } as File;
    // The tray's destination carries the folder's name for display; it must not reach the API.
    const destination = { driveId: "d1", parentId: null, relativePath: "Trip/Day 1", folderName: "My Files" };
    const transport = { put: async () => ({ etag: '"e"' }) };
    await new FileUpload(file, destination, { api: graphqlUploadApi, transport, sleep: async () => {} }).run();
    await graphqlUploadApi.abort("i1");

    expect(calls.map((c) => c.query.match(/mutation (\w+)/)![1])).toEqual(["BeginUpload", "SignParts", "CompleteUpload", "AbortUpload"]);
    for (const c of calls) expect(check(c.query, c.variables), c.query.match(/mutation (\w+)/)![1]).toEqual([]);
    expect((calls[0]!.variables.input as { relativePath: string }).relativePath).toBe("Trip/Day 1");
  });

  it("would catch a field the API doesn't take", () => {
    const begin = calls.find((c) => c.query.includes("beginUpload"))!;
    const input = { ...(begin.variables.input as object), folderName: "My Files" };
    expect(check(begin.query, { input }).join()).toMatch(/folderName/);
  });
});
