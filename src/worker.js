// Only app assets are eligible. Never cache requests to Discogs, credentials or user media.
const prefix = "groovebin:" + self.registration.scope + ":";
const cacheName = prefix + version;
const urls = assets.map((path) => new URL(path, self.registration.scope));
const shell = urls.filter((url) => !url.href.startsWith(self.registration.scope + "scan/")).map((url) => url.href);
const allowed = new Set(urls.map((url) => url.href));
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell.map((url) => new Request(url, { cache: "reload" })))));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
      await self.clients.claim();
    })()
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname === new URL(self.registration.scope).pathname) url.pathname += "index.html";
  url.search = "";
  if (!allowed.has(url.href)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(url.href);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(url.href, response.clone()).catch(() => {});
      return response;
    })()
  );
});
