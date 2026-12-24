import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";

/** Claims in a clang-auth access token (cookie or API-key exchange). */
export interface Claims extends JWTPayload {
  sub: string;
  email: string;
  name: string | null;
  /** App slug → roles the user holds there. */
  apps: Record<string, string[]>;
  /** `["api_key"]` when the token was exchanged from an API key (scripts, the MCP server). */
  amr?: string[];
}

export interface VerifierOptions {
  jwksUrl: string;
  issuer: string;
  /** Overrides the remote JWKS (tests). */
  keys?: JWTVerifyGetKey;
}

export type Verifier = (token: string) => Promise<Claims | undefined>;

/**
 * Returns a function that verifies a clang-auth token: ES256 signature against the JWKS,
 * issuer and expiry. Anything invalid (forged, expired, unknown key, wrong issuer) is `undefined`.
 * The remote JWKS is fetched once and cached for the life of the Lambda container.
 */
export function createVerifier(opts: VerifierOptions): Verifier {
  const keys = opts.keys ?? createRemoteJWKSet(new URL(opts.jwksUrl));
  return async (token) => {
    try {
      const { payload } = await jwtVerify<Claims>(token, keys, {
        issuer: opts.issuer,
        algorithms: ["ES256"],
        clockTolerance: 30,
      });
      if (typeof payload.sub !== "string" || typeof payload.apps !== "object" || payload.apps === null) {
        return undefined;
      }
      return payload;
    } catch {
      return undefined;
    }
  };
}
