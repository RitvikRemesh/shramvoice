const CACHE_PREFIX = "shramvoice-shell-";
const CACHE_NAME = `${CACHE_PREFIX}v3`;
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./styles.css",
  "./i18n.js",
  "./app.js",
  "./cloud.js",
  "./manifest.webmanifest",
  "./icons/shramvoice-icon.svg",
  "./icons/shramvoice-192.png",
  "./icons/shramvoice-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const requestUrl = new URL(request.url);
  const isSupabaseRequest = /\/(?:rest|auth|storage|functions)\/v1(?:\/|$)/.test(requestUrl.pathname);
  if (requestUrl.origin !== self.location.origin || isSupabaseRequest) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        const contentType = response.headers.get("content-type") || "";
        if (response.ok && contentType.includes("text/html")) {
          const cache = await caches.open(CACHE_NAME);
          try {
            await cache.put("./index.html", response.clone());
          } catch (error) {
            console.error("Could not update the cached ShramVoice page.", error);
          }
        }
        return response;
      } catch (error) {
        const cached = await caches.match(request) || await caches.match("./index.html");
        if (cached) return cached;
        throw error;
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let response;
    try {
      response = await fetch(request, { signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      try {
        await cache.put(request, response.clone());
      } catch (error) {
        console.error("Could not cache a ShramVoice app resource.", error);
      }
    }
    return response;
  })());
});
