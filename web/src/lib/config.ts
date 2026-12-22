/**
 * Base URL of the Clang Drive GraphQL API, without a trailing slash.
 * `process.env.NEXT_PUBLIC_API_URL` must be read literally so Next.js inlines it at build time.
 */
export function apiUrl(raw: string | undefined = process.env.NEXT_PUBLIC_API_URL): string {
  return (raw ?? "http://localhost:4100").replace(/\/+$/, "");
}
