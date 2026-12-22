import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { loadConfig } from "../config.js";

const APP_ORIGIN = "https://drive.clintonlangosch.com";

describe("CORS", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ config: loadConfig({ CORS_ORIGINS: APP_ORIGIN }) });
  });

  afterAll(async () => {
    await app.close();
  });

  it("allows the app origin with credentials on preflight", async () => {
    const res = await app.inject({
      method: "OPTIONS",
      url: "/graphql",
      headers: {
        origin: APP_ORIGIN,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("echoes the app origin on a real request", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      headers: { origin: APP_ORIGIN },
      payload: { query: "{ hello }" },
    });
    expect(res.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("gives no CORS grant to other origins", async () => {
    const res = await app.inject({
      method: "OPTIONS",
      url: "/graphql",
      headers: { origin: "https://evil.example.com", "access-control-request-method": "POST" },
    });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("never allows a wildcard", async () => {
    const res = await app.inject({ method: "GET", url: "/health", headers: { origin: "null" } });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("loadConfig", () => {
  it("parses a comma-separated origin list and trims trailing slashes", () => {
    expect(loadConfig({ CORS_ORIGINS: "https://a.example.com/, http://localhost:3000" }).corsOrigins).toEqual([
      "https://a.example.com",
      "http://localhost:3000",
    ]);
  });

  it("defaults to the local web app", () => {
    expect(loadConfig({}).corsOrigins).toEqual(["http://localhost:3000"]);
  });
});
