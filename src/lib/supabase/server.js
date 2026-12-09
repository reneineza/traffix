/**
 * Server Supabase client, for Server Components, Route Handlers and Actions.
 *
 * Reads the session from the request cookies and refreshes it through the
 * cookie store, so RLS applies to every query exactly as it does in the
 * browser. This client uses the ANON key: server code does not get elevated
 * database rights by virtue of running on the server.
 */

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicSupabaseConfig } from "./config.js";

/**
 * Create a request-scoped server client.
 *
 * Must be awaited: `cookies()` is async in Next.js 15 and later.
 * Returns null when Supabase is not configured.
 */
export async function createClient() {
  const { url, anonKey, configured } = publicSupabaseConfig();
  if (!configured) return null;

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Writing cookies throws when called during a Server Component
          // render. Session refresh is handled by the middleware, so
          // swallowing this is correct rather than merely convenient.
        }
      },
    },
  });
}
