import { describe, expect, it, vi } from "vitest";
import { gql } from "./graphql";

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe("gql", () => {
  it("posts the query with credentials and returns data", async () => {
    const f = fakeFetch(200, { data: { hello: "hi" } });
    await expect(gql<{ hello: string }>("{ hello }", undefined, f)).resolves.toEqual({ hello: "hi" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/graphql$/);
    expect(init.credentials).toBe("include");
    expect(init.method).toBe("POST");
  });

  it("throws the first GraphQL error", async () => {
    const f = fakeFetch(200, { errors: [{ message: "nope" }] });
    await expect(gql("{ hello }", undefined, f)).rejects.toThrow("nope");
  });

  it("throws on a non-OK response without errors", async () => {
    const f = fakeFetch(502, {});
    await expect(gql("{ hello }", undefined, f)).rejects.toThrow("502");
  });
});
