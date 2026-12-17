// Guards the service worker's caching boundary: financial API responses and
// authenticated pages must never be served from, or written to, Cache Storage.
import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ORIGIN = "https://trackwise.test";

type FakeRequest = { url: string; method: string; mode: string };
type FetchEvent = { request: FakeRequest; respondWith: (r: unknown) => void };

function loadServiceWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const context = vm.createContext({
    URL,
    console,
    self: {
      location: new URL(ORIGIN),
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        listeners[type] = fn;
      },
      clients: { claim: async () => {} },
      skipWaiting: () => {},
    },
  });
  vm.runInContext(readFileSync("public/sw.js", "utf8"), context);
  return {
    strategyFor: context.strategyFor as (r: FakeRequest) => string,
    isCacheable: context.isCacheable as (r: unknown) => boolean,
    dispatchFetch(request: FakeRequest) {
      let responded = false;
      const event: FetchEvent = { request, respondWith: () => void (responded = true) };
      listeners.fetch(event);
      return responded;
    },
  };
}

const req = (path: string, init: Partial<FakeRequest> = {}): FakeRequest => ({
  url: path.startsWith("http") ? path : ORIGIN + path,
  method: "GET",
  mode: "cors",
  ...init,
});

test("financial and auth API requests are never intercepted", () => {
  const sw = loadServiceWorker();
  for (const path of [
    "/api/expenses",
    "/api/dashboard",
    "/api/budget",
    "/api/expenses/123",
    "/api/auth/session",
    "/api/auth/csrf",
  ]) {
    assert.equal(sw.strategyFor(req(path)), "bypass", path);
    assert.equal(sw.strategyFor(req(path, { mode: "navigate" })), "bypass", `${path} (navigate)`);
    assert.equal(sw.dispatchFetch(req(path)), false, `${path} respondWith`);
  }
});

test("writes are never intercepted", () => {
  const sw = loadServiceWorker();
  for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
    assert.equal(sw.strategyFor(req("/api/expenses", { method })), "bypass", method);
    assert.equal(sw.strategyFor(req("/dashboard", { method, mode: "navigate" })), "bypass", method);
  }
});

test("pages go to the network (offline fallback only), never cache-first", () => {
  const sw = loadServiceWorker();
  for (const path of ["/", "/dashboard", "/expenses"]) {
    assert.equal(sw.strategyFor(req(path, { mode: "navigate" })), "navigate", path);
  }
  // Client-side route data (React Server Component payloads) is not touched.
  assert.equal(sw.strategyFor(req("/dashboard?_rsc=abc")), "bypass");
  assert.equal(sw.strategyFor(req("/expenses")), "bypass");
});

test("only hashed build assets, icons and the offline page are cache-first", () => {
  const sw = loadServiceWorker();
  assert.equal(sw.strategyFor(req("/_next/static/chunks/app.js")), "cache-first");
  assert.equal(sw.strategyFor(req("/_next/static/css/app.css")), "cache-first");
  assert.equal(sw.strategyFor(req("/icons/icon-192.png")), "cache-first");
  assert.equal(sw.strategyFor(req("/offline.html")), "cache-first");
  assert.equal(sw.strategyFor(req("/manifest.webmanifest")), "bypass");
  assert.equal(sw.strategyFor(req("/_next/image?url=x")), "bypass");
});

test("cross-origin requests are not intercepted", () => {
  const sw = loadServiceWorker();
  assert.equal(sw.strategyFor(req("https://fonts.googleapis.com/css2?family=Inter")), "bypass");
  assert.equal(
    sw.strategyFor(req("https://accounts.google.com/o/oauth2/auth", { mode: "navigate" })),
    "bypass",
  );
});

test("responses marked private or no-store are never written to the cache", () => {
  const sw = loadServiceWorker();
  const res = (cacheControl: string | null, extra: object = {}) => ({
    ok: true,
    type: "basic",
    headers: new Headers(cacheControl ? { "Cache-Control": cacheControl } : {}),
    ...extra,
  });
  assert.equal(sw.isCacheable(res("public, max-age=31536000, immutable")), true);
  assert.equal(sw.isCacheable(res(null)), true);
  assert.equal(sw.isCacheable(res("no-store, max-age=0")), false);
  assert.equal(sw.isCacheable(res("private, no-cache")), false);
  assert.equal(sw.isCacheable(res(null, { ok: false })), false);
  assert.equal(sw.isCacheable(res(null, { type: "opaque" })), false);
});
