/**
 * clang-auth settings for the web app. Both are public (not secrets), so they're NEXT_PUBLIC_
 * and read literally so Next.js inlines them for the browser.
 */
export function authBaseUrl(raw: string | undefined = process.env.NEXT_PUBLIC_AUTH_BASE_URL): string {
  return (raw ?? "https://auth.clintonlangosch.com").replace(/\/+$/, "");
}

export const APP_SLUG = "drive";

export const ACCESS_COOKIE = "ca_access";

/** The auth service's sign-in page, returning to `returnTo` afterwards. */
export function loginUrl(returnTo: string, base: string = authBaseUrl()): string {
  return `${base}/login?redirect_uri=${encodeURIComponent(returnTo)}`;
}
