const version = 'groovebin-365abf8e82399022dfb0';
const assets = ["/assets/js/theme.js","/assets/fonts/Sora-Regular.woff2","/assets/fonts/Sora-Semibold.woff2","/assets/fonts/VT323-Regular.woff2","Web437_IBM_VGA_8x16.woff","appearance.js","chunks/chunk-NM6J3ND7.js","chunks/chunk-TRRSS2XT.js","chunks/esm-XVA7HKEI.js","chunks/recognition-R35IU24U.js","chunks/src-2UWM5Z5O.js","favicon.svg","groovebin.css","groovebin.js","icon-180.png","icon-192.png","icon-512.png","index.html","manifest.webmanifest","maskable-512.png","phone.png","scan/eng.traineddata.gz","scan/tesseract-core-lstm.wasm.js","scan/tesseract-core-simd-lstm.wasm.js","scan/worker.min.js"];
// Only app assets are eligible. Never cache requests to Discogs, credentials or user media.
const urls = assets.map((path) => new URL(path, self.registration.scope));
const shell = urls.filter((url) => !url.pathname.includes("/scan/")).map((url) => url.href);
const allowed = new Set(urls.map((url) => url.href));
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(version).then((cache) => cache.addAll(shell.map((url) => new Request(url, { cache: "reload" })))));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("groovebin-") && key !== version) await caches.delete(key);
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
      const cache = await caches.open(version);
      const cached = await cache.match(url.href);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(url.href, response.clone()).catch(() => {});
      return response;
    })()
  );
});
