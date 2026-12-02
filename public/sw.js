async function clearCaches() {
  const cacheNames = await caches.keys();
  const results = await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)));
  if (results.some((deleted) => !deleted)) {
    console.error("One or more service-worker caches could not be deleted.");
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    try {
      await clearCaches();
    } catch (error) {
      console.error("Service-worker install cache cleanup failed:", error);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    try {
      await clearCaches();
    } catch (error) {
      console.error("Service-worker activation cache cleanup failed:", error);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.mode === "navigate"
    || (url.origin === self.location.origin
      && (url.pathname.startsWith("/_next/") || url.pathname.startsWith("/api/")))
  ) {
    event.respondWith(fetch(request));
  }
});
