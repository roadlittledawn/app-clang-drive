import { describe, expect, it, vi } from "vitest";
import { gql, NoAccessError, type GqlDeps } from "./graphql";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function deps(responses: Response[], refreshOk = true) {
  const queue = [...responses];
  return {
    fetch: vi.fn<typeof fetch>(async () => queue.shift()!),
    refresh: vi.fn<GqlDeps["refresh"]>(async () => refreshOk),
    onSignedOut: vi.fn<GqlDeps["onSignedOut"]>(),
  };
}

describe("gql", () => {
  it("posts the query with credentials and returns data", async () => {
    const d = deps([json(200, { data: { hello: "hi" } })]);
    await expect(gql<{ hello: string }>("{ hello }", undefined, d)).resolves.toEqual({ hello: "hi" });
    const [url, init] = d.fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/graphql$/);
    expect(init.credentials).toBe("include");
    expect(init.method).toBe("POST");
  });

  it("refreshes the session on 401 and retries once", async () => {
    const d = deps([json(401, {}), json(200, { data: { ok: true } })]);
    await expect(gql("{ ok }", undefined, d)).resolves.toEqual({ ok: true });
    expect(d.refresh).toHaveBeenCalledOnce();
    expect(d.onSignedOut).not.toHaveBeenCalled();
  });

  it("sends the user to sign in when there is no session", async () => {
    const d = deps([json(401, {})], false);
    await expect(gql("{ ok }", undefined, d)).rejects.toThrow("Signed out");
    expect(d.onSignedOut).toHaveBeenCalledOnce();
  });

  it("raises NoAccessError for a 403 FORBIDDEN without refreshing", async () => {
    const d = deps([json(403, { errors: [{ message: "no", extensions: { code: "FORBIDDEN" } }] })]);
    await expect(gql("{ ok }", undefined, d)).rejects.toBeInstanceOf(NoAccessError);
    expect(d.refresh).not.toHaveBeenCalled();
  });

  it("throws the first GraphQL error", async () => {
    await expect(gql("{ ok }", undefined, deps([json(200, { errors: [{ message: "nope" }] })]))).rejects.toThrow("nope");
  });
});
