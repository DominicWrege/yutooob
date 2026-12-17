// App-shell cache so the installed app opens offline. The API, video
// segments and other origins always go to the network.
const CACHE = "yutooob-shell-v1";
const MAX_ASSETS = 200;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => keys.filter((key) => key !== CACHE))
      .then((stale) => Promise.all(stale.map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const scope = new URL(self.registration.scope);
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  if (path === "api" || path.startsWith("api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstShell(request, scope.href));
  } else if (path.startsWith("assets/")) {
    event.respondWith(cacheFirst(request));
  }
});

// Every route renders the same index.html, so one cached copy serves them all.
async function networkFirstShell(request, shellUrl) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    const isHtml = response.headers.get("content-type")?.includes("text/html");
    if (response.ok && response.type === "basic" && isHtml) {
      await cache.put(shellUrl, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(shellUrl);
    if (cached) return cached;
    throw error;
  }
}

// Asset names carry a content hash, so a cached copy never goes stale.
async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    const assets = (await cache.keys()).filter((key) => key.url.includes("/assets/"));
    for (const key of assets.slice(0, Math.max(0, assets.length - MAX_ASSETS)))
      await cache.delete(key);
  }
  return response;
}
