/** Base URL of the Clang Drive GraphQL API, without a trailing slash. */
export function apiUrl(env: Record<string, string | undefined> = process.env): string {
  const url = env.NEXT_PUBLIC_API_URL ?? "http://localhost:4100";
  return url.replace(/\/+$/, "");
}
