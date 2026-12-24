import type { FastifyReply, FastifyRequest } from "fastify";
import { toAuthContext, type AuthContext } from "./context.js";
import type { Verifier } from "./verify.js";

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

export interface AuthHookOptions {
  verify: Verifier;
  appSlug: string;
  /** Origins allowed for cookie-authenticated requests (CSRF defense). */
  allowedOrigins: string[];
  /** Called after a successful authentication (users directory). Must not throw. */
  onAuthenticated?: (auth: AuthContext) => void | Promise<void>;
}

type ErrorCode = "UNAUTHENTICATED" | "FORBIDDEN" | "BAD_REQUEST";

function sendError(reply: FastifyReply, status: number, code: ErrorCode, message: string) {
  return reply.code(status).type("application/json").send({ errors: [{ message, extensions: { code } }] });
}

/**
 * Authenticates every /graphql request. Order matters:
 * 1. POST with a JSON body only (forces a CORS preflight for browsers; no GraphQL over GET).
 * 2. A present `Authorization: Bearer` header wins. If it's invalid the answer is 401, never a cookie fallback.
 * 3. Otherwise the `ca_access` cookie, and then the Origin must be on the allowlist.
 * 4. The token must carry a grant for this app (`apps[slug]`), else 403.
 */
export function createAuthHook(opts: AuthHookOptions) {
  const allowed = new Set(opts.allowedOrigins);

  return async function authHook(request: FastifyRequest, reply: FastifyReply) {
    if (request.method !== "POST") {
      reply.header("allow", "POST");
      return sendError(reply, 405, "BAD_REQUEST", "Use POST for GraphQL requests.");
    }
    const contentType = request.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      return sendError(reply, 415, "BAD_REQUEST", "Send GraphQL requests as application/json.");
    }

    const header = request.headers.authorization;
    let via: AuthContext["via"];
    let token: string | undefined;
    if (header !== undefined) {
      const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
      if (!match) {
        reply.header("www-authenticate", 'Bearer error="invalid_token"');
        return sendError(reply, 401, "UNAUTHENTICATED", "Malformed Authorization header.");
      }
      token = match[1];
      via = "bearer";
    } else {
      token = request.cookies?.ca_access;
      via = "cookie";
    }

    const claims = token ? await opts.verify(token) : undefined;
    if (!claims) {
      if (via === "bearer") reply.header("www-authenticate", 'Bearer error="invalid_token"');
      return sendError(reply, 401, "UNAUTHENTICATED", "Not signed in, or the session expired.");
    }

    if (via === "cookie") {
      const origin = request.headers.origin;
      if (origin === undefined || !allowed.has(origin)) {
        return sendError(reply, 403, "FORBIDDEN", "Request origin not allowed.");
      }
    }

    const roles = claims.apps[opts.appSlug];
    if (!Array.isArray(roles)) {
      return sendError(reply, 403, "FORBIDDEN", "You don't have access to Clang Drive.");
    }

    request.auth = toAuthContext(claims, roles, via);
    await opts.onAuthenticated?.(request.auth);
  };
}
