const CACHE_PREFIX = "soalku-pwa-";
const CACHE_VERSION = "__SOALKU_SW_VERSION__";
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/mascot/dragon-head-logo.png",
  "/icons/icon-192x192.png?v=2",
  "/icons/icon-512x512.png?v=2",
  "/icons/icon-maskable-192x192.png?v=2",
  "/icons/icon-maskable-512x512.png?v=2",
  "/icons/apple-touch-icon.png?v=2",
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(
      STATIC_ASSETS.map(async (asset) => {
        const res = await fetch(new Request(asset, { cache: "no-cache" }));
        if (res.ok) await cache.put(asset, res);
      })
    );
    const htmlRes = await cache.match("/index.html");
    if (htmlRes) {
      const html = await htmlRes.text();
      const entryAssets = Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+\.(?:js|css))"/g), (match) => match[1]);
      await cache.addAll([...new Set(entryAssets)]);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone()).catch(() => {});
        return response;
      } catch {
        return await cache.match(request) ?? await cache.match("/index.html") ?? Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Vite's same-origin module requests can carry a different Origin header than the precache fetch.
    const cached = await cache.match(request, { ignoreVary: url.pathname.startsWith("/assets/") });
    return cached ?? await fetch(request).then(async (response) => {
      if (response.ok && response.type === "basic") await cache.put(request, response.clone()).catch(() => {});
      return response;
    }).catch(() => Response.error());
  })());
});
