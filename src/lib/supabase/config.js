/**
 * Supabase and map configuration, read from the environment once and validated
 * here so a missing variable produces one clear message rather than an opaque
 * failure deep inside a query.
 */

/** Public Supabase settings. Safe to reference from client components. */
export function publicSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return { url, anonKey, configured: Boolean(url && anonKey) };
}

/**
 * True when Supabase credentials are present.
 *
 * Traffix is built to be inspectable before it is connected: with no
 * credentials the application still renders, and every data-backed page shows
 * a setup notice explaining what to configure. That is more useful than a
 * stack trace, and it means the interface can be reviewed before a database
 * exists.
 */
export function isSupabaseConfigured() {
  return publicSupabaseConfig().configured;
}

/** Message shown wherever the database is needed but not configured. */
export const SETUP_MESSAGE =
  "Traffix is not yet connected to a Supabase project. Copy .env.example to .env.local, add your project URL and anon key, then restart the development server. See README.md for the full setup steps.";

/* -------------------------------------------------------------------------- */
/* Map tiles                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Map tile configuration.
 *
 * Defaults to the public OpenStreetMap tile service so the platform has no
 * dependency on a paid mapping vendor. Every value is overridable, so an
 * organisation can point Traffix at a self-hosted or commercial raster tile
 * endpoint without a code change.
 */
export function mapConfig() {
  return {
    tileUrl:
      process.env.NEXT_PUBLIC_MAP_TILE_URL ??
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution:
      process.env.NEXT_PUBLIC_MAP_TILE_ATTRIBUTION ??
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    subdomains: (process.env.NEXT_PUBLIC_MAP_TILE_SUBDOMAINS ?? "abc").split(""),
    maxZoom: Number(process.env.NEXT_PUBLIC_MAP_MAX_ZOOM ?? 19),
    // Default view: the Nyabugogo area of Kigali, the focus of the first
    // deployment. Overridable per environment, and each project may carry its
    // own centroid which takes precedence.
    defaultCentre: [
      Number(process.env.NEXT_PUBLIC_MAP_DEFAULT_LAT ?? -1.9394),
      Number(process.env.NEXT_PUBLIC_MAP_DEFAULT_LNG ?? 30.0586),
    ],
    defaultZoom: Number(process.env.NEXT_PUBLIC_MAP_DEFAULT_ZOOM ?? 13),
  };
}

/** Application version string, stamped onto field submissions. */
export const APP_VERSION = "0.1.0";
