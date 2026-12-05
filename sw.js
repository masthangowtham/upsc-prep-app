const CACHE_NAME = "preppulse-shell-v1";

self.addEventListener("install", (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) =>
            cache.addAll([
                "./",
                "./index.html",
                "./dashboard.html",
                "./styles.css",
                "./config.js",
                "./theme.js",
                "./quiz.js",
                "./dashboard.js",
                "./manifest.json"
            ]).catch(() => { })
        )
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener("fetch", (event) => {
    const req = event.request;
    if (req.method !== "GET") return;

    const url = new URL(req.url);
    // Let Google Apps Script, Google Fonts, and Chart.js CDN bypass SW caching
    if (url.origin !== self.location.origin) return;

    // Normalize cache key without ?v= cache-buster so offline fallback works cleanly
    const cacheKey = url.origin + url.pathname;

    event.respondWith(
        fetch(req)
            .then((networkRes) => {
                if (networkRes && networkRes.ok) {
                    const copy = networkRes.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy));
                }
                return networkRes;
            })
            .catch(() => caches.match(cacheKey))
    );
});