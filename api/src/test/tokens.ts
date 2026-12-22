import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";

export const TEST_ISSUER = "https://auth.test";

/** A throwaway ES256 key standing in for clang-auth, plus a signer for test tokens. */
export async function createTestAuth(kid = "test-key") {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" };
  const keys = createLocalJWKSet({ keys: [jwk] });

  async function sign(
    claims: Partial<JWTPayload> & { apps?: Record<string, string[]>; amr?: string[] } = {},
    opts: { sub?: string; issuer?: string; expiresIn?: string | number; key?: CryptoKey; kid?: string } = {},
  ) {
    return new SignJWT({
      email: "me@example.com",
      name: "Me",
      apps: { drive: ["user"] },
      ...claims,
    })
      .setProtectedHeader({ alg: "ES256", kid: opts.kid ?? kid })
      .setSubject(opts.sub ?? "user-1")
      .setIssuer(opts.issuer ?? TEST_ISSUER)
      .setIssuedAt()
      .setJti(crypto.randomUUID())
      .setExpirationTime(opts.expiresIn ?? "15m")
      .sign(opts.key ?? privateKey);
  }

  return { keys, sign };
}
