import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { publicOrigin, resolveToken } from "./verify";
import { loginUrl } from "./settings";

const ISSUER = "https://auth.test";

describe("resolveToken", () => {
  let keys: ReturnType<typeof createLocalJWKSet>;
  let sign: (apps: Record<string, string[]>, opts?: { issuer?: string; exp?: number }) => Promise<string>;

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k", alg: "ES256" }] });
    sign = (apps, opts = {}) =>
      new SignJWT({ email: "me@example.com", name: "Me", apps })
        .setProtectedHeader({ alg: "ES256", kid: "k" })
        .setSubject("u1")
        .setIssuer(opts.issuer ?? ISSUER)
        .setIssuedAt()
        .setExpirationTime(opts.exp ?? "15m")
        .sign(privateKey);
  });

  it("is anonymous without a token", async () => {
    expect(await resolveToken(undefined, ISSUER, keys)).toEqual({ status: "anonymous" });
  });

  it("is ok with a drive grant", async () => {
    expect(await resolveToken(await sign({ drive: ["user"] }), ISSUER, keys)).toEqual({ status: "ok" });
  });

  it("is forbidden when signed in without a drive grant", async () => {
    expect(await resolveToken(await sign({ health: ["admin"] }), ISSUER, keys)).toEqual({ status: "forbidden" });
  });

  it("is anonymous for an expired token or the wrong issuer", async () => {
    expect(await resolveToken(await sign({ drive: [] }, { exp: Math.floor(Date.now() / 1000) - 120 }), ISSUER, keys)).toEqual({
      status: "anonymous",
    });
    expect(await resolveToken(await sign({ drive: [] }, { issuer: "https://evil" }), ISSUER, keys)).toEqual({
      status: "anonymous",
    });
  });
});

describe("publicOrigin and loginUrl", () => {
  it("prefers forwarded headers", () => {
    const h = new Headers({ "x-forwarded-host": "drive.clintonlangosch.com", "x-forwarded-proto": "https" });
    expect(publicOrigin(h, "http://internal:3000")).toBe("https://drive.clintonlangosch.com");
  });

  it("falls back to the request origin", () => {
    expect(publicOrigin(new Headers(), "http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("builds the sign-in URL with an encoded return address", () => {
    expect(loginUrl("https://drive.clintonlangosch.com/a?b=1", "https://auth.x")).toBe(
      "https://auth.x/login?redirect_uri=https%3A%2F%2Fdrive.clintonlangosch.com%2Fa%3Fb%3D1",
    );
  });
});
