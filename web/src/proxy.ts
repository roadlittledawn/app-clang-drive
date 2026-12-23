import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, authBaseUrl, loginUrl } from "@/lib/auth/settings";
import { publicOrigin, resolveToken } from "@/lib/auth/verify";

/**
 * Page protection with clang-auth:
 * - no / expired / invalid ca_access → 302 to the clang-auth sign-in page, returning here
 * - valid token without a `drive` grant → the no-access page (a redirect would loop)
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // Public links work without signing in (R34); the API checks the link.
  if (pathname === "/no-access" || pathname.startsWith("/s/")) return NextResponse.next();

  const base = authBaseUrl();
  const state = await resolveToken(request.cookies.get(ACCESS_COOKIE)?.value, base);
  if (state.status === "ok") return NextResponse.next();
  if (state.status === "forbidden") {
    return NextResponse.rewrite(new URL("/no-access", request.url));
  }
  const returnTo = `${publicOrigin(request.headers, request.nextUrl.origin)}${pathname}${search}`;
  return NextResponse.redirect(loginUrl(returnTo, base));
}

export const config = {
  matcher: [
    // Everything except Next.js assets, the favicon and image files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
