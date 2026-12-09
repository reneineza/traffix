/* eslint-disable no-restricted-globals */
/**
 * Traffix field service worker.
 *
 * PURPOSE
 * -------
 * Keep the fieldwork interface usable with no connection. A surveyor on the
 * corridor may lose signal for an entire shift, and the application must open,
 * render an assigned task and accept data entry regardless.
 *
 * WHAT IS AND IS NOT CACHED
 * -------------------------
 * Cached: the app shell, static assets, and the /field routes.
 *
 * NOT cached: anything under /api, and any navigation outside /field. Serving
 * a stale API response to a field form would be worse than failing — the
 * surveyor could be shown yesterday's task list and record against the wrong
 * stop. Submissions are never intercepted either: they are queued in
 * IndexedDB by the page, which is the single source of truth for pending work.
 *
 * STRATEGY
 * --------
 *   Navigations      network first, falling back to the cached shell offline
 *   Static assets    cache first (immutable, content-hashed by the framework)
 *   API requests     network only, never cached
 */

const VERSION = "traffix-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;

/**
 * Minimal precache.
 *
 * Deliberately small: Next.js asset filenames are content-hashed and change
 * every build, so enumerating them here would go stale immediately. Assets are
 * cached as they are requested instead, and the offline page guarantees a
 * usable response for a navigation that misses.
 */
const PRECACHE = ["/field", "/offline"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // Individually, so one failure does not abort the whole install.
      await Promise.allSettled(PRECACHE.map((url) => cache.add(new Request(url, { cache: "reload" }))));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Drop caches from previous versions.
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => !n.startsWith(VERSION)).map((n) => caches.delete(n))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Only GET is cacheable. A POST submission must always reach the network or
  // fail outright, so the page can keep it queued.
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Same-origin only. Map tiles come from a third party and are left to the
  // browser's own HTTP cache.
  if (url.origin !== self.location.origin) return;

  // Never cache API traffic. A stale task list or a stale instrument
  // definition would cause data to be recorded against the wrong thing.
  if (url.pathname.startsWith("/api/")) return;

  // Never cache the auth flow.
  if (url.pathname.startsWith("/auth/") || url.pathname === "/login") return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
  }
});

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    /\.(?:css|js|woff2?|ttf|png|jpe?g|svg|webp|ico)$/.test(pathname)
  );
}

/**
 * Navigation: try the network, fall back to cache.
 *
 * Network first rather than cache first, because a surveyor with a working
 * connection must get the current task list. The cache is the safety net, not
 * the default.
 */
async function handleNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);

  try {
    const response = await fetchWithTimeout(request, 6000);
    // Only cache successful, non-redirect responses for /field. Caching a
    // redirect to /login would trap the surveyor on the login page offline.
    if (response.ok && response.type !== "opaqueredirect") {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/field")) {
        cache.put(request, response.clone());
      }
    }
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;

    // Fall back to the field entry point, which renders from IndexedDB.
    const fieldShell = await cache.match("/field");
    if (fieldShell) return fieldShell;

    const offline = await cache.match("/offline");
    if (offline) return offline;

    return new Response(
      `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline — Traffix</title>
<style>
  body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;
       display:flex;min-height:100vh;align-items:center;justify-content:center;
       background:#f7f8fa;color:#333841;padding:24px}
  .card{max-width:24rem;text-align:center}
  h1{font-size:1.125rem;color:#14243a;margin:0 0 8px}
  p{font-size:0.875rem;line-height:1.6;color:#545b68;margin:0 0 8px}
</style></head>
<body><div class="card">
  <h1>You are offline</h1>
  <p>This page has not been saved for offline use. Open the field collection
     screen while you have a connection, and it will stay available afterwards.</p>
  <p>Any observations you have already recorded are safe on this device and
     will upload when the connection returns.</p>
</div></body></html>`,
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

/** Cache-first for immutable assets. */
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
}

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, ms);

    fetch(request, { signal: controller.signal })
      .then((response) => {
        clearTimeout(timer);
        resolve(response);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

/* -------------------------------------------------------------------------- */
/* Background sync                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Background sync.
 *
 * Where supported, the browser wakes the worker when connectivity returns.
 * The worker cannot read IndexedDB records and re-sign requests reliably on
 * its own, so it signals open pages to run their own sync instead. If no page
 * is open, the next launch picks the queue up — nothing is lost either way.
 */
self.addEventListener("sync", (event) => {
  if (event.tag !== "traffix-observation-sync") return;

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of clients) {
        client.postMessage({ type: "TRAFFIX_SYNC_REQUEST", reason: "background-sync" });
      }
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "TRAFFIX_SKIP_WAITING") {
    self.skipWaiting();
  }
});
