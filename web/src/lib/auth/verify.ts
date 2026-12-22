import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { APP_SLUG } from "./settings";

/**
 * Server-side (proxy) check of the clang-auth cookie, ported from web-app-health-dashboard.
 * It only decides between showing the page, sending the user to sign in, or the no-access
 * page. The API verifies every request itself; this just avoids flashing an empty app.
 */
export type AuthState = { status: "ok" } | { status: "anonymous" } | { status: "forbidden" };

let remote: { base: string; keys: JWTVerifyGetKey } | undefined;

function keysFor(base: string): JWTVerifyGetKey {
  if (!remote || remote.base !== base) {
    remote = { base, keys: createRemoteJWKSet(new URL(`${base}/.well-known/jwks.json`)) };
  }
  return remote.keys;
}

export async function resolveToken(
  token: string | undefined,
  base: string,
  keys: JWTVerifyGetKey = keysFor(base),
): Promise<AuthState> {
  if (!token) return { status: "anonymous" };
  try {
    const { payload } = await jwtVerify(token, keys, { issuer: base, algorithms: ["ES256"], clockTolerance: 30 });
    const apps = payload.apps as Record<string, unknown> | undefined;
    if (typeof payload.sub !== "string" || typeof apps !== "object" || apps === null) return { status: "anonymous" };
    return Array.isArray(apps[APP_SLUG]) ? { status: "ok" } : { status: "forbidden" };
  } catch {
    // Expired, forged or signed by an unknown key: treat as signed out.
    return { status: "anonymous" };
  }
}

/**
 * The origin the browser used. Behind Netlify (and `netlify dev`) request.url can carry an
 * internal host, so prefer forwarded headers. clang-auth only redirects back to registered
 * origins, so a spoofed header can't become an open redirect.
 */
export function publicOrigin(headers: Headers, fallback: string): string {
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!host) return fallback;
  const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? new URL(fallback).protocol.replace(/:$/, "");
  return `${proto}://${host.split(",")[0]!.trim().toLowerCase()}`;
}
