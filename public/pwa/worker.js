/* global FLOWDAY_BUILD */
const cachePrefix = "flowday-pwa-";
const shellCache = `${cachePrefix}shell-${FLOWDAY_BUILD}`;
const staticCache = `${cachePrefix}immutable-v1`;
const offlinePage = new URL("/pwa/offline.html", self.location.origin).href;
const maxStaticEntries = 160;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(shellCache);
      const response = await fetch(offlinePage, {
        cache: "reload",
        credentials: "omit",
        redirect: "error",
      });
      if (!response.ok) throw new Error("Offline page unavailable");
      await cache.put(offlinePage, response);
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const entries = await caches.keys();
        await Promise.all(
          entries
            .filter(
              (key) =>
                key.startsWith(cachePrefix) &&
                key !== shellCache &&
                key !== staticCache,
            )
            .map((key) => caches.delete(key)),
        );
      } finally {
        await self.clients.claim();
      }
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "FLOWDAY_ACTIVATE_UPDATE")
    event.waitUntil(self.skipWaiting());
});

async function networkNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    return (
      (await caches
        .open(shellCache)
        .then((cache) => cache.match(offlinePage))
        .catch(() => undefined)) ??
      new Response("FlowDay 当前离线，请联网后重试。", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    );
  }
}

async function immutableAsset(request) {
  const cache = await caches.open(staticCache).catch(() => null);
  const cached = await cache?.match(request.url).catch(() => undefined);
  if (cached) return cached;

  const response = await fetch(request, { credentials: "omit" });
  if (
    cache &&
    response.ok &&
    !response.redirected &&
    /\bpublic\b/i.test(response.headers.get("Cache-Control") ?? "") &&
    /\bimmutable\b/i.test(response.headers.get("Cache-Control") ?? "") &&
    !/\b(?:private|no-store)\b/i.test(
      response.headers.get("Cache-Control") ?? "",
    ) &&
    /^(?:text\/(?:css|javascript)|application\/(?:x-)?javascript|font\/)/i.test(
      response.headers.get("Content-Type") ?? "",
    )
  ) {
    try {
      await cache.put(request.url, response.clone());
      const keys = await cache.keys();
      const excess = keys.length - maxStaticEntries;
      if (excess > 0)
        await Promise.all(
          keys.slice(0, excess).map((key) => cache.delete(key)),
        );
    } catch {
      // A browser may deny storage even though the asset can still load.
    }
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/api" ||
    url.pathname === "/auth/callback"
  )
    return;
  if (
    request.mode === "navigate" &&
    ["/", "/auth", "/auth/"].includes(url.pathname)
  ) {
    event.respondWith(networkNavigation(request));
  } else if (
    url.pathname.startsWith("/_next/static/") &&
    !url.search &&
    ["script", "style", "font"].includes(request.destination) &&
    !request.headers.has("Range")
  ) {
    event.respondWith(immutableAsset(request));
  }
});
