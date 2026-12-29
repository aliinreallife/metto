/// <reference lib="esnext" />
/// <reference lib="webworker" />
// metto offline service worker (Serwist Configurator mode).
//
// Deterministic precaching: `serwist build` injects the real production
// manifest (hashed _next/static, prerendered HTML, public/ assets) into
// `self.__SW_MANIFEST`. No hand-maintained hashed file list.
//
// Conservative runtime policy:
// - precache: app shell + build assets + local JSON/icons (versioned)
// - CacheFirst: immutable same-origin /_next/static
// - NetworkFirst (+ pathname-aware offline document fallback): same-origin
//   navigations/RSC — a failed `/map?...` serves precached `/map`, never `/`
// - NetworkFirst: /holidays.version.json + /metro-data-manifest.json
//   update pointers (not precached)
// - CacheFirst: immutable content-addressed metro-data chunks
//   (/data/schedule-<key>.<hash>.json, /data/stations.<hash>.json)
// - NetworkOnly: same-origin /api/* and version-pinned dataset downloads
//   (/holidays.json?v=…, /schedule-data.json?v=… legacy)
// - Cross-origin: NO blanket route — unmatched requests (Nominatim,
//   Esri, timestamp.ir, fonts, …) are handled directly by the
//   browser, never cached. Sole exception: the narrow opportunistic CARTO
//   raster-tile rule below (policy-bounded, see lib/map/carto-tiles.ts).
// Only cacheable responses are ever stored (no errors, no redirects).
import { showPush } from "../lib/ride-push/inbox";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import {
  CacheFirst,
  CacheableResponsePlugin,
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
  Serwist,
  registerQuotaErrorCallback,
} from "serwist";
import {
  CARTO_TILE_CACHE,
  MAX_CARTO_TILES,
  MAX_CARTO_TILE_AGE_S,
  isCacheableTileResponse,
  isCartoTileRequest,
  stripTileAuthHeaders,
} from "../lib/map/carto-tiles";
import {
  isDataManifestRequest,
  isScheduleChunkRequest,
  isVersionedScheduleRequest,
} from "../lib/schedule/sw-routes";
import {
  CANONICAL_STATIC_DOCS,
  MAX_CACHED_GUIDES,
  OFFLINE_GUIDE_FALLBACK,
  canonicalDocFallbackFor,
  canonicalGuideCacheUrl,
  guideCacheNameForManifest,
  guidePathsFromManifest,
  guideDocFallbackFor,
  isCacheableGuideResponse,
  isGuideDocumentPath,
  isGuideNavigationRequest,
  isStaleGuideCacheName,
  localFirstDocumentPath,
  isLocalAppDocumentPath,
  isTehranTabAlias,
  precachePathForDocument,
} from "../lib/offline/document-fallback";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

// Tile response gate: only genuine tiles enter the cache — never
// redirects, opaqueredirects, errors, or 3xx/4xx/5xx statuses.
const cartoTileCacheGuard = {
  cacheWillUpdate: async ({ response }: { response: Response }) =>
    isCacheableTileResponse({
      status: response.status,
      type: response.type,
      redirected: response.redirected,
    })
      ? response
      : null,
};

const cartoTileStrategy = new CacheFirst({
  cacheName: CARTO_TILE_CACHE,
  plugins: [
    cartoTileCacheGuard,
    new ExpirationPlugin({
      maxEntries: MAX_CARTO_TILES,
      maxAgeSeconds: MAX_CARTO_TILE_AGE_S,
      // LRU bookkeeping only; hard retention is the 30-day provider cap.
    }),
  ],
});

// Build-scoped runtime cache for visited station and line guides.
// Rotates automatically when `/_next/static/*` build assets change so cached
// guide HTML can never reference deleted client chunks after an upgrade.
const GUIDE_CACHE = guideCacheNameForManifest(self.__SW_MANIFEST ?? []);
const GUIDE_FETCH_TIMEOUT_MS = 8000;

async function putVisitedGuide(
  cacheName: string,
  cacheKey: string,
  response: Response,
): Promise<void> {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(cacheKey, response);
    const keys = await cache.keys();
    if (keys.length > MAX_CACHED_GUIDES) {
      await Promise.all(
        keys.slice(0, keys.length - MAX_CACHED_GUIDES).map((k) => cache.delete(k)),
      );
    }
  } catch {
    // Best-effort: storage pressure must never break navigation.
  }
}

// Storage pressure: drop optional caches (basemap tiles, visited guides) first
// — core offline shell and metro routing data (precache) are never sacrificed.
registerQuotaErrorCallback(async () => {
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k === CARTO_TILE_CACHE || k === GUIDE_CACHE || isStaleGuideCacheName(k, GUIDE_CACHE))
        .map((k) => caches.delete(k)),
    );
  } catch {
    // Best-effort.
  }
});

// Any guide documents explicitly included in the precache manifest (empty in
// normal builds now that guides are cached on demand in GUIDE_CACHE).
const guidePaths = new Set(guidePathsFromManifest(self.__SW_MANIFEST ?? [], self.location.origin));

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // Safe updates: a waiting worker NEVER takes over mid-session on its own
  // (skipWaiting: false) and the app NEVER reloads for updates: the waiting
  // worker activates naturally once old clients are gone. The SKIP_WAITING
  // handler below exists only for development/testing and explicit future
  // recovery flows — no user-facing update UI may depend on it.
  skipWaiting: false,
  clientsClaim: true,
  // A ready cache must not start a speculative network navigation in parallel.
  navigationPreload: false,
  runtimeCaching: [
    {
      // Opportunistic CARTO raster tiles the user actually viewed (Leaflet
      // <img> requests only — see isCartoTileRequest). CacheFirst: cache,
      // else network, caching only validated 200 cors/basic responses —
      // opaque is rejected so a no-cors regression can never refill this
      // 300-entry cache with quota-padded responses (see carto-tiles.ts).
      // Bounded by MAX_CARTO_TILES / MAX_CARTO_TILE_AGE_S (provider terms);
      // NOT part of offline readiness; Esri stays unmatched (network-only).
      matcher: ({ url, request, sameOrigin }) =>
        !sameOrigin &&
        isCartoTileRequest({
          hostname: url.hostname,
          pathname: url.pathname,
          method: request.method,
          destination: (request as Request).destination,
        }),
      handler: (async ({
        request,
        event,
      }: {
        request: Request;
        event: ExtendableEvent;
      }) => {
        try {
          // Privacy + CORS: first-party auth headers (set only by
          // test/CI harnesses via page-context headers) must never leave
          // our origin on tile requests. Besides leaking credentials to
          // the tile CDN, custom headers force a CORS preflight on every
          // tile fetch, which the CDN rejects — breaking tiles and their
          // offline cache exactly where coverage matters. The cache key
          // (URL) is untouched, and headerless traffic skips the rebuild.
          const headers = new Headers(request.headers);
          if (stripTileAuthHeaders(headers)) {
            request = new Request(request, { headers });
          }
          const response = await cartoTileStrategy.handle({ request, event });
          return response ?? Response.error();
        } catch {
          // Offline cache miss (or any failure): a handled failure lets
          // Leaflet fire tileerror and show the offline-basemap banner —
          // no fake tile, no unhandled Serwist `no-response` rejection.
          return Response.error();
        }
      }),
    },
    {
      // Immutable hashed build output. Same-origin only; only GET callers
      // reach runtime caching, and only 200/basic responses are stored.
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && url.pathname.startsWith("/_next/static/"),
      handler: new CacheFirst({
        cacheName: "metto-next-static",
        plugins: [
          new CacheableResponsePlugin({ statuses: [200] }),
          new ExpirationPlugin({
            maxEntries: 128,
            maxAgeSeconds: 30 * 24 * 60 * 60,
            maxAgeFrom: "last-used",
          }),
        ],
      }),
    },
    {
      // Holiday version pointer: tiny, polled at startup, must revalidate
      // online (deliberately NOT precached). Offline it falls back to the
      // last runtime-cached copy; failure just keeps the current dataset.
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && url.pathname === "/holidays.version.json",
      handler: new NetworkFirst({
        cacheName: "metto-holiday-version",
        networkTimeoutSeconds: 5,
        plugins: [
          new CacheableResponsePlugin({ statuses: [200] }),
          new ExpirationPlugin({
            maxEntries: 2,
            maxAgeSeconds: 7 * 24 * 60 * 60,
            maxAgeFrom: "last-used",
          }),
        ],
      }),
    },
    {
      // Metro data manifest (timetable update pointer): tiny, polled at
      // startup, must revalidate online (deliberately NOT precached — see
      // serwist.config.js globIgnores). Offline it falls back to the last
      // runtime-cached copy; failure just keeps the current timetable.
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && isDataManifestRequest(url.pathname),
      handler: new NetworkFirst({
        cacheName: "metto-data-manifest",
        networkTimeoutSeconds: 5,
        plugins: [
          new CacheableResponsePlugin({ statuses: [200] }),
          new ExpirationPlugin({
            maxEntries: 2,
            maxAgeSeconds: 7 * 24 * 60 * 60,
            maxAgeFrom: "last-used",
          }),
        ],
      }),
    },
    {
      // Immutable metro-data chunks: the content hash in the filename
      // guarantees a different URL whenever content changes, so CacheFirst
      // with a bounded LRU is safe. Old hashes stay cached until evicted —
      // existing clients keep working across deploys. The updater still
      // SHA-256-verifies every chunk before activation (never trust cache).
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && isScheduleChunkRequest(url.pathname),
      handler: new CacheFirst({
        cacheName: "metto-data-chunks",
        plugins: [
          new CacheableResponsePlugin({ statuses: [200] }),
          new ExpirationPlugin({
            // Two full sets of the ten current line chunks. The validated
            // active and rollback datasets live independently in IndexedDB.
            maxEntries: 20,
            maxAgeSeconds: 90 * 24 * 60 * 60,
            maxAgeFrom: "last-used",
          }),
        ],
      }),
    },
    {
      // Version-pinned timetable downloads (`/schedule-data.json?v=…`,
      // legacy v1 manifests) intentionally bypass the precached bare
      // `/schedule-data.json` key and always go to the network when online.
      // The bare precached entry stays the offline bootstrap fallback.
      // Offline the pinned request just fails and the caller keeps
      // last-known-good.
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && isVersionedScheduleRequest(url.pathname, url.search),
      handler: new NetworkOnly(),
    },
    {
      // Precached core datasets (schedule/holidays/icons/manifest) are
      // served deterministically by the precache route — no runtime rule
      // here, so a stale or empty runtime cache can never shadow them.
      // Version-pinned holiday downloads (`/holidays.json?v=…`) intentionally
      // bypass the precache key and always go to the network when online.
      matcher: ({ url, sameOrigin }) =>
        sameOrigin &&
        url.pathname === "/holidays.json" &&
        url.search.length > 0,
      handler: new NetworkOnly(),
    },
    {
      // Reserved same-origin API path for holiday data: never cached
      // (first matching rule wins, so keep this before navigations).
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && url.pathname === "/api/holidays",
      handler: new NetworkOnly(),
    },
    {
      // Server/API routes are never part of the offline core.
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && url.pathname.startsWith("/api/"),
      handler: new NetworkOnly(),
    },
    {
      // A query-bearing app document can miss the ordinary precache route.
      // Use the ACTIVE worker's exact version, never an arbitrary older
      // response or the waiting worker's cache. Request URL stays intact.
      // Tehran tab aliases (`/tehran/{route,map,stations,nearby}`) are not
      // duplicated in precache: online they fall through to NetworkFirst so
      // distinct alias metadata/titles stay intact, while offline they serve
      // the canonical precached root tab immediately.
      matcher: ({ request, sameOrigin }) => {
        if (!sameOrigin || request.method !== "GET") return false;
        const path = localFirstDocumentPath(
          {
            mode: request.mode,
            destination: request.destination,
            url: request.url,
            origin: self.location.origin,
          },
          guidePaths,
        );
        if (path === null) return false;
        if (isTehranTabAlias(path) && self.navigator.onLine !== false) return false;
        return true;
      },
      handler: async ({ request }: { request: Request }): Promise<Response> => {
        const path = new URL(request.url).pathname;
        const precachePath = precachePathForDocument(path) ?? path;
        const cached = await serwist.matchPrecache(precachePath);
        if (cached?.ok && cached.headers.get("content-type")?.includes("text/html")) return cached;
        // No matching installed version (eviction/incomplete install).
        return fetch(request);
      },
    },
    {
      // Visited station and line guides: cached on demand in a build-scoped
      // runtime cache (`metto-guides-<hash>`) keyed by canonical pathname so
      // EN/FA queries share one copy. Already-visited guides serve locally
      // with zero CDN requests within the active build; unvisited guides fetch
      // once online (bounded timeout) and fall back to the precached
      // `/offline-guide` page when offline or unreachable.
      matcher: ({ request, sameOrigin }) =>
        sameOrigin &&
        request.method === "GET" &&
        isGuideNavigationRequest({
          mode: request.mode,
          destination: request.destination,
          url: request.url,
          origin: self.location.origin,
        }),
      handler: async ({
        request,
        event,
      }: {
        request: Request;
        event: ExtendableEvent;
      }): Promise<Response> => {
        const cacheKey = canonicalGuideCacheUrl(request.url, self.location.origin);
        if (!cacheKey) return fetch(request);
        try {
          const cache = await caches.open(GUIDE_CACHE);
          const cached = await cache.match(cacheKey);
          if (cached?.ok && cached.headers.get("content-type")?.includes("text/html")) {
            return cached;
          }
        } catch {
          // Cache Storage unavailable — fall through to network.
        }
        try {
          if (self.navigator.onLine === false) {
            throw new Error("guide-offline");
          }
          // Pass the original FetchEvent request so the browser preserves
          // navigation semantics, same-origin credentials, and offline state;
          // race against a bounded timeout so lie-fi uplinks still fall back.
          const fetchPromise = fetch(request);
          fetchPromise.catch(() => {});
          let timer: ReturnType<typeof setTimeout> | undefined;
          let response: Response;
          try {
            response = await Promise.race([
              fetchPromise,
              new Promise<never>((_, reject) => {
                timer = setTimeout(
                  () => reject(new Error("guide-fetch-timeout")),
                  GUIDE_FETCH_TIMEOUT_MS,
                );
              }),
            ]);
          } finally {
            if (timer !== undefined) clearTimeout(timer);
          }
          if (
            isCacheableGuideResponse({
              status: response.status,
              type: response.type,
              redirected: response.redirected,
              contentType: response.headers.get("content-type"),
            })
          ) {
            event.waitUntil(putVisitedGuide(GUIDE_CACHE, cacheKey, response.clone()));
          }
          return response;
        } catch {
          const fallback = await serwist.matchPrecache(OFFLINE_GUIDE_FALLBACK);
          if (fallback?.ok && fallback.headers.get("content-type")?.includes("text/html")) {
            return fallback;
          }
          return Response.error();
        }
      },
    },
    {
      // Same-origin navigations + App Router RSC. NetworkFirst keeps
      // deployments fresh. Offline, failed navigations resolve through the
      // pathname-aware fallback entries below (canonical precached
      // document per tab); RSC failures propagate untouched — HTML is
      // never served as a fake RSC response.
      // Only 200 basic HTML/RSC responses are stored (no errors, no
      // redirects — those would poison the cache across deploys).
      matcher: ({ request, sameOrigin, url }) => {
        if (!sameOrigin || request.method !== "GET") return false;
        if (url.pathname.startsWith("/api/")) return false;
        if (request.mode === "navigate") return true;
        const dest = (request as Request).destination;
        if (dest === "document") return true;
        // App Router client navigation (RSC payload).
        try {
          return (
            request.headers.get("RSC") === "1" ||
            request.headers.get("Next-Router-Prefetch") === "1"
          );
        } catch {
          return false;
        }
      },
      handler: new NetworkFirst({
        cacheName: "metto-pages",
        networkTimeoutSeconds: 8,
        plugins: [
          new CacheableResponsePlugin({ statuses: [200] }),
          new ExpirationPlugin({
            maxEntries: 32,
            maxAgeSeconds: 7 * 24 * 60 * 60,
            maxAgeFrom: "last-used",
          }),
        ],
      }),
    },
  ],
  fallbacks: {
    // Pathname-aware offline documents: a failed navigation to e.g.
    // `/map?from=ahang&to=aliabad` resolves to the precached canonical
    // `/map` document (query ignored ONLY for the cache lookup — the
    // browser URL is never touched). Never `/` for other pages, never a
    // fallback for unknown routes, and never HTML for RSC (non-navigate
    // requests match no entry and fail normally).
    entries: [...CANONICAL_STATIC_DOCS, ...guidePaths].map((pathname) => ({
      url: precachePathForDocument(pathname) ?? pathname,
      matcher: ({ request }: { request: Request }) =>
        (guidePaths.has(pathname) ? guideDocFallbackFor(pathname, {
          mode: request.mode, destination: request.destination,
          url: request.url, origin: self.location.origin,
        }, guidePaths) : canonicalDocFallbackFor(pathname as `/${string}`, {
          mode: request.mode, destination: request.destination,
          url: request.url, origin: self.location.origin,
        })) !== null,
    })),
  },
});

// User-controlled update: only skip waiting on explicit page request.
self.addEventListener("message", (event) => {
  const data = event.data as { type?: string; pathname?: string } | null;
  if (data?.type === "SKIP_WAITING") void self.skipWaiting();
  if (data?.type === "METTO_GUIDE_READY" && event.ports[0]) {
    // Ask the ACTIVE controller, not a waiting worker's cache. Old workers
    // do not answer, so older installations retain the previous fallback.
    const port = event.ports[0];
    const pathname = data.pathname ?? "";
    event.waitUntil((async () => {
      let ready = false;
      try {
        if (guidePaths.has(pathname) || isLocalAppDocumentPath(pathname)) {
          const precachePath = precachePathForDocument(pathname) ?? pathname;
          const cached = await serwist.matchPrecache(precachePath);
          ready = cached?.ok === true && !!cached.headers.get("content-type")?.includes("text/html");
        } else if (isGuideDocumentPath(pathname)) {
          const cacheKey = canonicalGuideCacheUrl(pathname, self.location.origin);
          if (cacheKey) {
            const cache = await caches.open(GUIDE_CACHE);
            const cached = await cache.match(cacheKey);
            ready = cached?.ok === true && !!cached.headers.get("content-type")?.includes("text/html");
          }
        }
      } catch { /* storage may have been evicted */ }
      port.postMessage({ ready });
    })());
  }
});

// Some hosting adapters move font assets before the build-time glob runs.
// Read the installed stylesheet URLs, never guess a filename or fetch a
// third-party font. Reuse the existing cache for immutable Next assets.
async function warmOfflineFonts() {
  const paths = (self.__SW_MANIFEST ?? []).map(entry =>
    new URL(typeof entry === "string" ? entry : entry.url, self.location.origin));
  if (paths.some(url => url.pathname.endsWith(".woff2"))) return;
  const fonts = new Set<string>();
  for (const css of paths) {
    if (css.origin !== self.location.origin || !css.pathname.endsWith(".css")) continue;
    const cached = await serwist.matchPrecache(css.href);
    if (!cached) continue;
    const text = await cached.text();
    for (const match of text.matchAll(/url\(\s*["']?([^"'()\s]+\.woff2(?:\?[^"'()\s]*)?)/gi)) {
      const url = new URL(match[1], css);
      if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")) fonts.add(url.href);
    }
  }
  const cache = await caches.open("metto-next-static");
  await Promise.allSettled([...fonts].map(async url => {
    if (await cache.match(url)) return;
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4000) });
    if (response.status === 200 && response.type === "basic" &&
        !response.headers.get("content-type")?.includes("text/html")) {
      await cache.put(url, response);
    }
  }));
}

// Safe cache lifecycle migration on activate:
// - remove legacy hand-written `metto-v*` caches;
// - remove stale build-scoped `metto-guides-*` caches from prior deploys;
// - prune any guide HTML previously cached in `metto-pages` by older workers.
// Serwist's own `handleActivate` also purges removed precache entries (including
// the ~194 previously bulk-precached station/line guide HTML documents).
self.addEventListener("activate", (event) => {
  // A missing font must never prevent the offline planner from activating.
  event.waitUntil(warmOfflineFonts().catch(() => {}));
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter(
              (k) =>
                k === "metto-v3" ||
                k.startsWith("metto-v") ||
                isStaleGuideCacheName(k, GUIDE_CACHE),
            )
            .map((k) => caches.delete(k)),
        );
        if (keys.includes("metto-pages")) {
          const pagesCache = await caches.open("metto-pages");
          const pageReqs = await pagesCache.keys();
          await Promise.all(
            pageReqs
              .filter((req) => {
                try {
                  return isGuideDocumentPath(new URL(req.url).pathname);
                } catch {
                  return false;
                }
              })
              .map((req) => pagesCache.delete(req)),
          );
        }
      } catch {
        // Cache cleanup is best-effort; precache integrity is unaffected.
      }
    })(),
  );
});

self.addEventListener("push", event => {
  if (!event.data) return;
  let payload: unknown;
  try { payload = event.data.json(); } catch { return; }
  event.waitUntil(showPush(self.registration, payload));
});

self.addEventListener("notificationclick", (event) => {
  if (event.notification.data?.ride !== true) return;
  event.notification.close();
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window" });
    const planner = clients.find(client => new URL(client.url).pathname === "/route");
    if (planner) await planner.focus();
    else await self.clients.openWindow("/route");
  })());
});

serwist.addEventListeners();
