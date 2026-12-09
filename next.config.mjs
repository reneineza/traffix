/** @type {import('next').NextConfig} */
const nextConfig = {
  // `cacheComponents` is intentionally disabled. Traffix pages are
  // authentication- and request-scoped (every query is filtered by the signed-in
  // user's organisation/project membership), so component-level caching would
  // need explicit cache-boundary handling on every data read. Revisit once the
  // read model is stable.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        // The fieldwork service worker must be allowed to control the whole
        // origin so it can cache the /field routes for offline use.
        source: "/sw.js",
        headers: [
          { key: "Service-Worker-Allowed", value: "/" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
