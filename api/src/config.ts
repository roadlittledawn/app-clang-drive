/** Runtime configuration read from the environment. */
export interface Config {
  /** Origins allowed to call the API from a browser with credentials. */
  corsOrigins: string[];
}

const DEFAULT_CORS_ORIGINS = "http://localhost:3000";

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  return {
    corsOrigins: parseList(env.CORS_ORIGINS ?? DEFAULT_CORS_ORIGINS),
  };
}

function parseList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}
