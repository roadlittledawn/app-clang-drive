import { apiKeyClient, ApiKeyRejectedError } from "./auth.js";
import type { Config } from "./config.js";

/** A GraphQL error from the API, or a key problem, with the API's code (FORBIDDEN, NOT_FOUND…). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type Gql = <T = Record<string, unknown>>(query: string, variables?: Record<string, unknown>) => Promise<T>;

/**
 * Calls the Clang Drive GraphQL API with a clang-auth access token exchanged from the API key
 * (auth.ts). Errors come back as ApiError with a message that says what to do.
 */
export function graphqlClient(config: Config, fetchImpl: typeof fetch = (i, init) => globalThis.fetch(i, init)): Gql {
  const keysUrl = `${config.authBaseUrl}/keys?app=drive`;
  const fix = `Create a key at ${keysUrl}, put it in mcp-server/.env as CLANG_AUTH_API_KEY, then reconnect (/mcp in Claude Code).`;
  const client = config.apiKey ? apiKeyClient({ authBaseUrl: config.authBaseUrl, apiKey: config.apiKey, fetch: fetchImpl }) : undefined;

  return async <T>(query: string, variables?: Record<string, unknown>): Promise<T> => {
    if (!client) throw new ApiError("API_KEY_MISSING", `CLANG_AUTH_API_KEY is not set. ${fix}`);
    let res: Response;
    try {
      res = await client.fetch(`${config.apiBaseUrl}/graphql`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // A string, so auth.ts can send it again after a 401.
        body: JSON.stringify({ query, variables }),
      });
    } catch (err) {
      if (err instanceof ApiKeyRejectedError) {
        throw new ApiError(
          "API_KEY_REJECTED",
          `clang-auth at ${config.authBaseUrl} rejected the API key: it was revoked or expired, the user is disabled or lost access to Clang Drive, or the key is from a different clang-auth (check AUTH_BASE_URL). ${fix}`,
        );
      }
      throw err;
    }
    const text = await res.text();
    let body: { data?: T; errors?: { message: string; extensions?: { code?: string } }[] };
    try {
      body = JSON.parse(text);
    } catch {
      throw new ApiError("INVALID_RESPONSE", `The API answered ${res.status} with something that isn't JSON: ${text.slice(0, 200)}`);
    }
    const first = body.errors?.[0];
    if (first) throw new ApiError(first.extensions?.code ?? `HTTP_${res.status}`, first.message);
    if (!res.ok || !body.data) throw new ApiError(`HTTP_${res.status}`, `The API answered ${res.status}.`);
    return body.data;
  };
}
