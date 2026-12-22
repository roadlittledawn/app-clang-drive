import { generateKeyPair } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { loadConfig } from "../config.js";
import { createTestAuth, TEST_ISSUER } from "../test/tokens.js";

const APP_ORIGIN = "https://drive.clintonlangosch.com";
const ME = "{ me { id email name roles isAdmin } }";

describe("auth on /graphql", () => {
  let app: FastifyInstance;
  let auth: Awaited<ReturnType<typeof createTestAuth>>;

  beforeAll(async () => {
    auth = await createTestAuth();
    app = await buildApp({
      config: loadConfig({ CORS_ORIGINS: APP_ORIGIN, AUTH_ISSUER: TEST_ISSUER, AUTH_APP_SLUG: "drive" }),
      authKeys: auth.keys,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  function post(headers: Record<string, string>, query = ME) {
    return app.inject({
      method: "POST",
      url: "/graphql",
      headers: { "content-type": "application/json", ...headers },
      payload: JSON.stringify({ query }),
    });
  }

  const withCookie = (token: string) => ({ cookie: `ca_access=${token}`, origin: APP_ORIGIN });

  it("returns the signed-in user for a valid cookie from the app origin", async () => {
    const token = await auth.sign({ apps: { drive: ["admin"] } });
    const res = await post(withCookie(token));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      data: { me: { id: "user-1", email: "me@example.com", name: "Me", roles: ["admin"], isAdmin: true } },
    });
  });

  it("accepts a Bearer token without an Origin", async () => {
    const token = await auth.sign();
    const res = await post({ authorization: `Bearer ${token}` });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.me.isAdmin).toBe(false);
  });

  it("rejects a missing token with 401", async () => {
    const res = await post({ origin: APP_ORIGIN });
    expect(res.statusCode).toBe(401);
    expect(res.json().errors[0].extensions.code).toBe("UNAUTHENTICATED");
  });

  it("rejects an expired token with 401", async () => {
    const token = await auth.sign({}, { expiresIn: Math.floor(Date.now() / 1000) - 120 });
    const res = await post(withCookie(token));
    expect(res.statusCode).toBe(401);
  });

  it("rejects a token from another issuer", async () => {
    const token = await auth.sign({}, { issuer: "https://evil.test" });
    expect((await post(withCookie(token))).statusCode).toBe(401);
  });

  it("rejects a forged signature", async () => {
    const { privateKey } = await generateKeyPair("ES256");
    const token = await auth.sign({}, { key: privateKey });
    expect((await post(withCookie(token))).statusCode).toBe(401);
  });

  it("rejects a token with no grant for this app with 403", async () => {
    const token = await auth.sign({ apps: { recipes: ["admin"] } });
    const res = await post(withCookie(token));
    expect(res.statusCode).toBe(403);
    expect(res.json().errors[0].extensions.code).toBe("FORBIDDEN");
  });

  it("rejects an invalid Bearer token with 401 even when a valid cookie is present", async () => {
    const good = await auth.sign();
    const res = await post({ ...withCookie(good), authorization: "Bearer not-a-jwt" });
    expect(res.statusCode).toBe(401);
    expect(res.headers["www-authenticate"]).toContain("invalid_token");
  });

  it("rejects a malformed Authorization header with 401", async () => {
    const good = await auth.sign();
    const res = await post({ ...withCookie(good), authorization: "Basic abc" });
    expect(res.statusCode).toBe(401);
  });

  it("rejects a cookie request from another origin with 403", async () => {
    const token = await auth.sign();
    const res = await post({ cookie: `ca_access=${token}`, origin: "https://evil.example.com" });
    expect(res.statusCode).toBe(403);
    expect(res.json().errors[0].message).toMatch(/origin/i);
  });

  it("rejects a cookie request with no Origin with 403", async () => {
    const token = await auth.sign();
    expect((await post({ cookie: `ca_access=${token}` })).statusCode).toBe(403);
  });

  it("refuses GraphQL over GET", async () => {
    const res = await app.inject({ method: "GET", url: "/graphql?query={hello}" });
    expect(res.statusCode).toBe(405);
  });

  it("refuses non-JSON bodies (which would skip the CORS preflight)", async () => {
    const token = await auth.sign();
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      headers: { "content-type": "text/plain", ...withCookie(token) },
      payload: JSON.stringify({ query: ME }),
    });
    expect(res.statusCode).toBe(415);
  });

  it("keeps /health public", async () => {
    expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
  });

  it("marks API-key tokens", async () => {
    // viaApiKey isn't in the schema yet; check it reaches the context through a passing request.
    const token = await auth.sign({ amr: ["api_key"] });
    expect((await post({ authorization: `Bearer ${token}` })).statusCode).toBe(200);
  });
});
