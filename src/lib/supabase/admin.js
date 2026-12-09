import "server-only";

/**
 * Privileged Supabase client. SERVER ONLY.
 *
 * This client uses the service-role key and therefore BYPASSES Row Level
 * Security entirely. The `server-only` import above makes the bundler fail if
 * this module is ever reached from client code, which is the guard that
 * matters most here.
 *
 * Legitimate uses are narrow:
 *   - inviting a user who has no account yet (needs auth.admin)
 *   - platform administration across organisations
 *   - instantiating a project template
 *
 * Everything else goes through `./server.js` so that RLS applies. Reaching for
 * this client to "just get the query working" is a bug: it means a policy is
 * wrong, and bypassing the policy hides the problem instead of fixing it.
 */

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      "Privileged Supabase client requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. This operation needs administrative database access and cannot run without them."
    );
  }

  return createSupabaseClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** True when privileged operations are available in this environment. */
export function hasAdminCredentials() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}
