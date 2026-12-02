import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

const PUBLIC_PATHS = ["/login"];

/**
 * Route guard: redirects unauthenticated requests to /login and signed-in users away from it.
 *
 * The session JWT is verified read-only. The Auth.js middleware wrapper is deliberately not used: it
 * re-issues the session cookie on every request, so a request already in flight during sign-out (for
 * example a link prefetch) could restore the session cookie that sign-out just deleted.
 *
 * This is the first line of defence only — every page and service re-checks the session against the
 * database and enforces role permissions on the server.
 */
export default async function proxy(request: NextRequest) {
  const secret = process.env.AUTH_SECRET;
  // Cookie name (and therefore the JWT salt) depends on whether Auth.js issued a __Secure- cookie.
  const token =
    (await getToken({ req: request, secret, secureCookie: true })) ??
    (await getToken({ req: request, secret, secureCookie: false }));
  const isLoggedIn = Boolean(token);
  const { pathname, search } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (isPublic) {
    return isLoggedIn ? NextResponse.redirect(new URL("/dashboard", request.nextUrl)) : NextResponse.next();
  }
  if (!isLoggedIn) {
    const loginUrl = new URL("/login", request.nextUrl);
    if (pathname !== "/") loginUrl.searchParams.set("callbackUrl", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/auth|api/health|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|ico)$).*)"],
};
