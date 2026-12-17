/* TrackWise service worker (hand-written, no build step).
 *
 * Caching policy for a financial app:
 *   - Cached: hashed build assets (/_next/static/*), app icons, the offline page.
 *   - NEVER cached: page HTML, /api/* (expenses, budgets, auth/session), anything
 *     cross-origin, anything that is not GET, any response marked no-store/private.
 * Page navigations always go to the network, so there is no stale app shell and no
 * private page is stored on the device; offline they fall back to /offline.html.
 *
 * Any edit to this file makes browsers install it as an update; the page then asks
 * the user to reload (see ServiceWorkerRegistrar.tsx). Bump VERSION to also drop
 * every previously cached asset.
 */
const VERSION = "v1";
const CACHE_PREFIX = "trackwise-";
const STATIC_CACHE = `${CACHE_PREFIX}static-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const PRECACHE_URLS = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png"];
const MAX_STATIC_ENTRIES = 150;

/** Decide how a request is handled: "navigate" | "cache-first" | "bypass". */
function strategyFor(request) {
  if (request.method !== "GET") return "bypass";
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return "bypass";
  if (url.pathname.startsWith("/api/")) return "bypass";
  if (request.mode === "navigate") return "navigate";
  if (url.pathname.startsWith("/_next/static/")) return "cache-first";
  if (url.pathname.startsWith("/icons/") || url.pathname === OFFLINE_URL) {
    return "cache-first";
  }
  return "bypass";
}

/** Only plain, successful, same-origin responses the server allows to be stored. */
function isCacheable(response) {
  if (!response || !response.ok || response.type !== "basic") return false;
  const cacheControl = (response.headers.get("Cache-Control") || "").toLowerCase();
  return !cacheControl.includes("no-store") && !cacheControl.includes("private");
}

async function trimCache(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_STATIC_ENTRIES; i++) {
    await cache.delete(keys[i]); // keys() is in insertion order: oldest first
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheable(response)) {
    await cache.put(request, response.clone());
    trimCache(cache);
  }
  return response;
}

async function networkWithOfflineFallback(request) {
  try {
    return await fetch(request);
  } catch (err) {
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    throw err;
  }
}

self.addEventListener("install", (event) => {
  // No skipWaiting here: an update waits until the user chooses to reload.
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== STATIC_CACHE)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const strategy = strategyFor(event.request);
  if (strategy === "navigate") {
    event.respondWith(networkWithOfflineFallback(event.request));
  } else if (strategy === "cache-first") {
    event.respondWith(cacheFirst(event.request));
  }
  // "bypass": do not call respondWith, the browser handles it normally.
});
