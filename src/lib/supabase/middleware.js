/**
 * Session refresh for the Next.js proxy.
 *
 * Supabase access tokens are short-lived. Without a refresh on each request
 * the session expires mid-session and the user is bounced to the login page
 * while still holding a valid refresh token. This runs on every matched
 * request, refreshes the token when needed, and writes the updated cookies
 * onto the response.
 */

import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { publicSupabaseConfig } from "./config.js";

/** Header carrying the request path through to Server Components. */
export const PATHNAME_HEADER = "x-traffix-pathname";

/**
 * Refresh the session and forward the request path.
 *
 * `requestHeaders` are merged into the REQUEST headers (not the response), so
 * `headers()` inside a Server Component can read them. The application shell
 * relies on this to learn which project is open: a layout has no access to the
 * params of the pages nested inside it.
 */
export async function updateSession(request, requestHeaders = {}) {
  const buildResponse = () => {
    const headers = new Headers(request.headers);
    for (const [key, value] of Object.entries(requestHeaders)) {
      if (value !== null && value !== undefined) headers.set(key, String(value));
    }
    return NextResponse.next({ request: { headers } });
  };

  let response = buildResponse();

  const { url, anonKey, configured } = publicSupabaseConfig();
  if (!configured) {
    // Nothing to refresh, and no reason to block the request: the pages
    // themselves render a setup notice.
    return { response, user: null, configured: false };
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        // Rebuilt so the refreshed cookies are visible to the request too,
        // not only returned to the browser.
        response = buildResponse();
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getUser() validates the token against the auth server. getSession() only
  // decodes the cookie, which can be forged, so it must never back an
  // authorisation decision.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return { response, user, configured: true };
}
