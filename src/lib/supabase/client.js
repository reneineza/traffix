"use client";

/**
 * Browser Supabase client.
 *
 * Uses the anon key and the signed-in session, so every query is subject to
 * Row Level Security. The service-role key is never referenced here — it
 * exists only in server-only modules.
 */

import { createBrowserClient } from "@supabase/ssr";
import { publicSupabaseConfig } from "./config.js";

let cached = null;

/**
 * Get the browser client. Memoised: creating a second client would set up a
 * second auth listener, and the two would compete over token refresh.
 *
 * Returns null when Supabase is not configured, so callers can render a setup
 * notice rather than crashing.
 */
export function createClient() {
  const { url, anonKey, configured } = publicSupabaseConfig();
  if (!configured) return null;
  if (cached) return cached;
  cached = createBrowserClient(url, anonKey);
  return cached;
}
