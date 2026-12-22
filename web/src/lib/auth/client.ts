import { authBaseUrl, loginUrl } from "./settings";

/**
 * Browser-side clang-auth helpers, ported from web-app-health-dashboard. The access token is an
 * HttpOnly cookie the page can't read; when it expires (every 15 minutes) the API answers 401 and
 * we ask the auth service for a new one with its own session cookie, then retry once.
 */

let redirecting = false;

export function redirectToLogin(returnTo: string = window.location.href): void {
  if (redirecting) return;
  redirecting = true;
  window.location.assign(loginUrl(returnTo));
}

// Concurrent 401s share one refresh call: the auth service is rate-limited across all apps.
let inFlight: Promise<boolean> | null = null;

/** Gets a fresh access-token cookie. Resolves false when there's no session. */
export function refreshSession(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  inFlight ??= fetchImpl(`${authBaseUrl()}/api/session/refresh`, { method: "POST", credentials: "include" })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** Ends the clang-auth session. This signs out of every app on clintonlangosch.com. */
export async function logout(fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    await fetchImpl(`${authBaseUrl()}/logout`, {
      method: "POST",
      credentials: "include",
      headers: { Accept: "application/json" },
    });
  } catch {
    // The 15-minute access token still expires on its own.
  }
}
