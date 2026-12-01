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
  canonicalDocFallbackFor,
  guidePathsFromManifest,
  guideDocFallbackFor,
  localFirstDocumentPath,
  isLocalAppDocumentPath,
} from "../lib/offline/document-fallback";

import { preservePreviousStatic, retainedStaticKey, UPDATE_STATIC_CACHE } from "../lib/offline/update-compat";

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

// Storage pressure: drop the optional tile cache first — core offline
// data (precache) is never sacrificed for basemap tiles.
registerQuotaErrorCallback(async () => {
  try {
    await caches.delete(CARTO_TILE_CACHE);
  } catch {
    // Best-effort.
  }
});

// The generated manifest is the authority for the published offline guides.
const guidePaths = new Set(guidePathsFromManifest(self.__SW_MANIFEST ?? [], self.location.origin));

const staticStrategy = new CacheFirst({
  cacheName: "metto-next-static",
  plugins: [
    new CacheableResponsePlugin({ statuses: [200] }),
    new ExpirationPlugin({ maxEntries: 128, maxAgeSeconds: 30 * 24 * 60 * 60, maxAgeFrom: "last-used" }),
  ],
});

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // The install listener below requests early activation only after
  // retaining older immutable assets. A failed install never activates.
  // No page is automatically reloaded, even for legacy clients.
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
      handler: async ({ request, event }) => {
        // The active precache handles current hashed assets first. Older
        // pages may still need exact old chunks after an update activates.
        try {
          const key = retainedStaticKey(request.url, self.location.origin);
          const retained = key ? await (await caches.open(UPDATE_STATIC_CACHE)).match(key) : undefined;
          if (retained?.ok) return retained;
        } catch { /* ordinary immutable-asset strategy remains available */ }
        return (await staticStrategy.handle({ request, event })) ?? Response.error();
      },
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
            maxEntries: 32,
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
      matcher: ({ request, sameOrigin }) => sameOrigin && request.method === "GET" &&
        localFirstDocumentPath({ mode: request.mode, destination: request.destination,
          url: request.url, origin: self.location.origin }, guidePaths) !== null,
      handler: async ({ request }: { request: Request }): Promise<Response> => {
        const path = new URL(request.url).pathname;
        const cached = await serwist.matchPrecache(path);
        if (cached?.ok && cached.headers.get("content-type")?.includes("text/html")) return cached;
        // No matching installed version (eviction/incomplete install).
        return fetch(request);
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
      url: pathname,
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

// This migration runs in the NEW worker, even if the old cached application
// knows nothing about updates. skipWaiting during install cannot activate a
// worker whose Serwist precache install fails. If retention fails, keep the
// previous controller and let normal lifecycle activation take over.
self.addEventListener("install", (event) => {
  if (!self.registration.active) return;
  event.waitUntil((async () => {
    if (await preservePreviousStatic(caches, self.location.origin, serwist.getPrecachedUrls())) {
      await self.skipWaiting();
    }
  })());
});

// Version and guide diagnostics, always answered by the queried worker.
self.addEventListener("message", (event) => {
  const data = event.data as { type?: string; pathname?: string } | null;
  if (data?.type === "METTO_APP_VERSION" && event.ports[0]) {
    event.ports[0].postMessage({ revision: serwist.getPrecacheKeyForUrl("/stations") ?? null });
  }
  if (data?.type === "METTO_GUIDE_READY" && event.ports[0]) {
    // Ask the ACTIVE controller, not a waiting worker's cache. Old workers
    // do not answer, so older installations retain the previous fallback.
    const port = event.ports[0];
    const pathname = data.pathname ?? "";
    event.waitUntil((async () => {
      let ready = false;
      try {
        if (guidePaths.has(pathname) || isLocalAppDocumentPath(pathname)) {
          const cached = await serwist.matchPrecache(pathname);
          ready = cached?.ok === true && !!cached.headers.get("content-type")?.includes("text/html");
        }
      } catch { /* storage may have been evicted */ }
      port.postMessage({ ready });
    })());
  }
});

// One-time migration: remove the legacy hand-written worker's caches so a
// stale `metto-v*` shell can never shadow the Serwist precache.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k === "metto-v3" || k.startsWith("metto-v"))
            .map((k) => caches.delete(k)),
        );
      } catch {
        // Cache cleanup is best-effort; precache integrity is unaffected.
      }
    })(),
  );
});

serwist.addEventListeners();
