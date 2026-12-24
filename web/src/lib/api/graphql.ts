import type { TypedDocumentString } from "@/gql/graphql";
import { redirectToLogin, refreshSession } from "../auth/client";
import { apiUrl } from "../config";

export interface GraphQLError {
  message: string;
  extensions?: { code?: string; reason?: string };
}

export interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLError[];
}

/** The API said the signed-in user has no grant for Clang Drive. */
export class NoAccessError extends Error {}

/** A GraphQL error from the API, with its code (NOT_FOUND, CONFLICT, …) and optional reason. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly reason?: string,
  ) {
    super(message);
  }
}

export interface GqlDeps {
  fetch: typeof fetch;
  refresh: () => Promise<boolean>;
  onSignedOut: () => void;
}

/**
 * Real browser dependencies. `fetch` is wrapped because calling it as a method of another object
 * (`deps.fetch(...)`) makes browsers throw ("Can only call Window.fetch on instances of Window").
 */
export const browserDeps = (): GqlDeps => ({
  fetch: (input, init) => globalThis.fetch(input, init),
  refresh: () => refreshSession(),
  onSignedOut: () => redirectToLogin(),
});

/**
 * Calls the Clang Drive GraphQL API from the browser. `credentials: "include"` sends the clang-auth
 * `ca_access` cookie to api.drive.clintonlangosch.com. On 401 it refreshes the session and retries
 * once; with no session it sends the user to sign in.
 */
export async function gql<T, V = Record<string, unknown>>(
  query: TypedDocumentString<T, V> | string,
  variables?: V,
  deps: GqlDeps = browserDeps(),
): Promise<T> {
  const send = () =>
    deps.fetch(`${apiUrl()}/graphql`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: query.toString(), variables }),
    });

  let res = await send();
  if (res.status === 401) {
    if (await deps.refresh()) {
      res = await send();
    }
    if (res.status === 401) {
      deps.onSignedOut();
      throw new Error("Signed out");
    }
  }

  const body = (await res.json()) as GraphQLResponse<T>;
  if (res.status === 403 && body.errors?.[0]?.extensions?.code === "FORBIDDEN") {
    throw new NoAccessError(body.errors[0].message);
  }
  const first = body.errors?.[0];
  if (first) throw new ApiError(first.message, first.extensions?.code, first.extensions?.reason);
  if (!res.ok || body.data === undefined) throw new Error(`API request failed (${res.status})`);
  return body.data;
}
