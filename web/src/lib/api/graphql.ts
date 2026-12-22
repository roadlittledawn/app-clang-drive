import { apiUrl } from "../config";

export interface GraphQLResponse<T> {
  data?: T;
  errors?: { message: string; extensions?: { code?: string } }[];
}

/**
 * Calls the Clang Drive GraphQL API from the browser. `credentials: "include"` sends the
 * clang-auth `ca_access` cookie to api.drive.clintonlangosch.com.
 */
export async function gql<T>(
  query: string,
  variables?: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const res = await fetchImpl(`${apiUrl()}/graphql`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await res.json()) as GraphQLResponse<T>;
  if (body.errors?.length) throw new Error(body.errors[0]!.message);
  if (!res.ok || body.data === undefined) throw new Error(`API request failed (${res.status})`);
  return body.data;
}
