import type { Claims } from "./verify.js";

/** Who is calling, after the auth hook has run. */
export interface AuthContext {
  userId: string;
  email: string;
  name: string | null;
  /** The caller's roles in this app (`apps[slug]`), e.g. ["admin"]. */
  roles: string[];
  isAdmin: boolean;
  /** True for tokens exchanged from a clang-auth API key (scripts, the MCP server). */
  viaApiKey: boolean;
  via: "cookie" | "bearer";
}

export function toAuthContext(claims: Claims, roles: string[], via: AuthContext["via"]): AuthContext {
  return {
    userId: claims.sub,
    email: claims.email,
    name: claims.name ?? null,
    roles,
    isAdmin: roles.includes("admin"),
    viaApiKey: claims.amr?.includes("api_key") ?? false,
    via,
  };
}
