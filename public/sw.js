/* Krikbuzz Live service worker — offline shell + scorecard cache (B2) and wicket push (B1).
 *
 * Caching strategy:
 *  - Navigations: network-first, fall back to the cached page, then to the cached /live shell.
 *  - GET /api/matches and /api/matches/:id/balls: network-first; on success the response is
 *    cached; when offline the cached copy is returned with `x-krikbuzz-offline: 1` and
 *    `x-krikbuzz-cached-at` headers so the UI can clearly label it as stale.
 *  - Static build assets (/_next/static, /icons): cache-first (they are content-hashed).
 *  - Everything else (POST, /ws, auth): never cached.
 */
const VERSION = "kb-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const DATA_CACHE = `${VERSION}-data`;
const STATIC_CACHE = `${VERSION}-static`;
const SHELL_URLS = ["/", "/live", "/manifest.webmanifest", "/icons/192"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isDataRequest(url) {
  return url.pathname === "/api/matches" || /^\/api\/matches\/[^/]+\/balls$/.test(url.pathname);
}

async function networkFirstData(request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) {
      const headers = new Headers(response.headers);
      headers.set("x-krikbuzz-cached-at", new Date().toISOString());
      const body = await response.clone().arrayBuffer();
      await cache.put(request, new Response(body, { status: 200, headers }));
    }
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: false });
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set("x-krikbuzz-offline", "1");
      return new Response(await cached.arrayBuffer(), { status: 200, headers });
    }
    return new Response(JSON.stringify({ error: { code: "OFFLINE", message: "Offline and no cached data" } }), {
      status: 503,
      headers: { "Content-Type": "application/json", "x-krikbuzz-offline": "1" },
    });
  }
}

async function networkFirstPage(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return (await cache.match(request)) || (await cache.match("/live")) || (await cache.match("/")) || Response.error();
  }
}

async function cacheFirstStatic(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/ws")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
  } else if (isDataRequest(url)) {
    event.respondWith(networkFirstData(request));
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirstStatic(request));
  }
});

/* ---------- B1: wicket push notifications ---------- */
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let data;
  try {
    data = event.data.json();
  } catch {
    return;
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Krikbuzz Live", {
      body: data.body || "",
      tag: data.tag, // same tag => no duplicate stacking for the same ball
      renotify: false,
      icon: "/icons/192",
      badge: "/icons/192",
      data: { url: data.url || "/live" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/live";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ("focus" in w) {
          w.navigate(target);
          return w.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
