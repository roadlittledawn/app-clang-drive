/** Runtime configuration read from the environment. */
export interface Config {
  /** Origins allowed to call the API from a browser with credentials. Also the Origin allowlist for cookie mutations. */
  corsOrigins: string[];
  auth: {
    /** clang-auth base URL, e.g. https://auth.clintonlangosch.com. Also the expected token issuer. */
    baseUrl: string;
    /** This app's slug in clang-auth (`apps[slug]` in the token). */
    appSlug: string;
    jwksUrl: string;
    issuer: string;
  };
  mongo: {
    /** Unset until the database is wired up (task 6); the users directory is skipped without it. */
    uri: string | undefined;
    dbName: string;
  };
}

const DEFAULT_CORS_ORIGINS = "http://localhost:3000";
const DEFAULT_AUTH_BASE_URL = "https://auth.clintonlangosch.com";

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const baseUrl = trimSlash(env.AUTH_BASE_URL ?? DEFAULT_AUTH_BASE_URL);
  return {
    corsOrigins: parseList(env.CORS_ORIGINS ?? DEFAULT_CORS_ORIGINS),
    auth: {
      baseUrl,
      appSlug: env.AUTH_APP_SLUG ?? "drive",
      jwksUrl: env.AUTH_JWKS_URL ?? `${baseUrl}/.well-known/jwks.json`,
      issuer: env.AUTH_ISSUER ?? baseUrl,
    },
    mongo: {
      uri: env.MONGODB_URI || undefined,
      dbName: env.MONGODB_DB ?? "clang-drive",
    },
  };
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, "");
}

function parseList(value: string): string[] {
  return value
    .split(",")
    .map((s) => trimSlash(s.trim()))
    .filter(Boolean);
}
