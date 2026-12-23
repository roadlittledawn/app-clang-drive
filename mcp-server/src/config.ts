/** Default endpoints: production. mcp-server/.env overrides them for local development. */
export const DEFAULT_API_URL = "https://api.drive.clintonlangosch.com";
export const DEFAULT_AUTH_BASE_URL = "https://auth.clintonlangosch.com";

export interface Config {
  /** ca_key_… for the `drive` app. Missing: the server starts, and each tool says how to get one. */
  apiKey: string | undefined;
  /** The Clang Drive API (GraphQL is at /graphql). */
  apiBaseUrl: string;
  authBaseUrl: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const trim = (url: string) => url.replace(/\/+$/, "");
  return {
    apiKey: env.CLANG_AUTH_API_KEY?.trim() || undefined,
    apiBaseUrl: trim(env.API_BASE_URL?.trim() || DEFAULT_API_URL),
    authBaseUrl: trim(env.AUTH_BASE_URL?.trim() || DEFAULT_AUTH_BASE_URL),
  };
}
