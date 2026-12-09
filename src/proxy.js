/**
 * Request proxy (Next.js 16).
 *
 * In Next.js 16 the `middleware` convention was renamed to `proxy`; the
 * function must be exported as `proxy` and runs on the Node.js runtime. See
 * node_modules/next/dist/docs/app/getting-started/proxy.md.
 *
 * Two jobs, and only two:
 *
 *   1. Refresh the Supabase session cookie. Access tokens are short-lived, so
 *      without this a user is signed out mid-session while still holding a
 *      valid refresh token.
 *
 *   2. An optimistic redirect for unauthenticated visitors, so they land on
 *      the sign-in page rather than on a protected shell that then has to
 *      bounce them.
 *
 * This is NOT the authorisation boundary. The framework documentation is
 * explicit that proxy should not be used as a session-management or
 * authorisation solution, and Traffix follows that: every protected page calls
 * a guard in `src/lib/auth/guards.js`, and the database enforces Row Level
 * Security underneath. The redirect here is a convenience for the common case,
 * nothing more.
 */

import { NextResponse } from "next/server";
import { PATHNAME_HEADER, updateSession } from "@/lib/supabase/middleware.js";

/** Routes reachable without a session. */
const PUBLIC_PATHS = [
  "/",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/accept-invite",
  "/auth/callback",
  "/auth/confirm",
  "/setup",
];

function isPublicPath(pathname) {
  return PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

export async function proxy(request) {
  const { pathname } = request.nextUrl;

  // The pathname is forwarded as a request header so the application shell can
  // tell which project is open. A layout cannot read the pathname itself — it
  // has no access to the params of the pages nested inside it.
  const { response, user, configured } = await updateSession(request, {
    [PATHNAME_HEADER]: pathname,
  });

  // With no Supabase credentials the application runs in setup mode: pages
  // render a configuration notice instead of redirecting into an auth flow
  // that cannot complete.
  if (!configured) {
    return response;
  }

  if (!user && !isPublicPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Preserve the destination so sign-in can return the user to it.
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // A signed-in user landing on the sign-in page goes to their dashboard.
  if (user && (pathname === "/login" || pathname === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/overview";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  /**
   * Skip static assets, image optimisation and the service worker.
   *
   * `sw.js` and `manifest.webmanifest` must NOT be matched: the service worker
   * is fetched without credentials, so passing it through the auth check would
   * redirect it to the login page and silently break offline fieldwork.
   */
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.webmanifest|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf)$).*)",
  ],
};
