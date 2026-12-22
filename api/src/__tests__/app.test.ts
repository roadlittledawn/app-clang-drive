import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { loadConfig } from "../config.js";

describe("api app", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ config: loadConfig({}) });
  });

  afterAll(async () => {
    await app.close();
  });

  it("reports health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, checks: { db: "skipped", s3: "skipped" } });
  });

  it("requires sign-in for GraphQL", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      payload: { query: "{ hello }" },
    });
    expect(res.statusCode).toBe(401);
  });
});
