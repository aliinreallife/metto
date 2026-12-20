/**
 * Narrow offline document fallback for the top-level static tabs.
 *
 * Background: Serwist precaches canonical documents (`/`, `/route`, `/map`,
 * `/stations`, `/nearby`) but only strips `utm_*`/`fbclid`
 * query params when matching, so a navigation like
 * `/map?from=ahang&to=aliabad` misses the precache entry. The fallback
 * below maps such requests back to their canonical precached document —
 * normalizing ONLY for the cache lookup. The browser URL is never mutated
 * or redirected.
 *
 * Rules encoded here (and mirrored in `app/sw.ts` fallback entries):
 * - same-origin only;
 * - full document navigations only (`request.mode === "navigate"`,
 *   defensively also `destination === "document"`) — RSC/Flight, API,
 *   assets and tiles can never match;
 * - exact pathname must be one of the canonical static documents below;
 * - unknown paths match nothing and fail normally offline.
 */

import { CITIES } from "../cities";

/** Precached explicit offline fallback for unvisited station and line guides. */
export const OFFLINE_GUIDE_FALLBACK = "/offline-guide" as const;

/** Prefix for build-scoped runtime caches of visited station and line guides. */
export const GUIDE_CACHE_PREFIX = "metto-guides-";

/** Maximum number of visited guide documents retained per build cache. */
export const MAX_CACHED_GUIDES = 64;

// Candidate documents are cached only when included in that deployment's
// static build. Inactive cities have no document to fall back to.
export const CANONICAL_STATIC_DOCS: ReadonlyArray<string> = [
  "/",
  "/route",
  "/map",
  "/stations",
  "/nearby",
  ...CITIES.flatMap(city => ["", "/route", "/map", "/stations", "/nearby"].map(view => `/${city.slug}${view}`)),
  "/cities",
  "/cities/map",
  "/cities/route",
  "/cities/nearby",
];

/** Tehran tab aliases whose offline fallback reuses the canonical root tab
 * precache entry instead of bulk-precaching 4 duplicate HTML documents. */
export const TEHRAN_ALIAS_TO_CANONICAL: Readonly<Record<string, `/${string}`>> = {
  "/tehran/route": "/route",
  "/tehran/map": "/map",
  "/tehran/stations": "/stations",
  "/tehran/nearby": "/nearby",
};

/** Exact-match check against the canonical static documents. */
export function isCanonicalStaticDoc(pathname: string): boolean {
  return (CANONICAL_STATIC_DOCS as ReadonlyArray<string>).includes(pathname);
}

/** True for Tehran tab aliases deduplicated out of the SW precache manifest. */
export function isTehranTabAlias(pathname: string): boolean {
  return Object.prototype.hasOwnProperty.call(TEHRAN_ALIAS_TO_CANONICAL, pathname);
}

/** Resolve the precached document path for a static app route (mapping Tehran
 * tab aliases to their canonical root tab HTML). */
export function precachePathForDocument(pathname: string): `/${string}` | null {
  if (isTehranTabAlias(pathname)) return TEHRAN_ALIAS_TO_CANONICAL[pathname];
  return isCanonicalStaticDoc(pathname) ? (pathname as `/${string}`) : null;
}

export interface DocumentFallbackRequestShape {
  mode: string;
  destination: string;
  url: string;
  origin: string;
}

/**
 * True when an offline-failed request should fall back to the precached
 * canonical document for `pathname`. Returns the canonical pathname to
 * look up (always identical to the entry's own pathname), or null.
 */
export function canonicalDocFallbackFor(
  pathname: `/${string}`,
  req: DocumentFallbackRequestShape,
): `/${string}` | null {
  if (req.mode !== "navigate") return null;
  // Defensive: navigation mode is the semantic criterion; destination is
  // an extra guard so non-document fetches can never match.
  if (req.destination !== "" && req.destination !== "document") return null;
  let url: URL;
  try {
    url = new URL(req.url, req.origin);
  } catch {
    return null;
  }
  if (url.origin !== req.origin) return null;
  if (url.pathname !== pathname) return null;
  return precachePathForDocument(pathname);
}

/** Only actual emitted, published guide paths may enter the offline document
 * table. Derive these from the build manifest, not guessed station slugs. */
export function isGuideDocumentPath(pathname: string): boolean {
  const match = /^\/([^/]+)\/(stations|lines)\/([a-z0-9-]+)$/.exec(pathname);
  if (!match || !CITIES.some(city => city.slug === match[1] && city.release === "public")) return false;
  return match[2] === "lines" ? /^\d+$/.test(match[3]) : match[3] !== "directory";
}

export function guidePathsFromManifest(entries: readonly (string | { url: string })[], origin: string): string[] {
  const paths = new Set<string>();
  for (const entry of entries) {
    try {
      const url = new URL(typeof entry === "string" ? entry : entry.url, origin);
      if (url.origin === origin && isGuideDocumentPath(url.pathname) && !url.search && !url.hash) paths.add(url.pathname);
    } catch { /* ignore invalid manifest entry */ }
  }
  return [...paths].sort();
}

export function guideDocFallbackFor(pathname: string, req: DocumentFallbackRequestShape, published: ReadonlySet<string>): string | null {
  if (!published.has(pathname) || req.mode !== "navigate" || (req.destination !== "" && req.destination !== "document")) return null;
  try {
    const url = new URL(req.url, req.origin);
    return url.origin === req.origin && url.pathname === pathname ? pathname : null;
  } catch { return null; }
}

/** City landing pages are real static destinations used by the guide
 * breadcrumbs. Only the root landing retains special redirect semantics. */
export function isLocalAppDocumentPath(path: string): boolean {
  return isCanonicalStaticDoc(path) && (path === "/cities" ||
    CITIES.some(city => city.release === "public" && path === `/${city.slug}`) ||
    /\/(route|map|stations|nearby)$/.test(path));
}

/** Versioned HTML is safe to reuse immediately for app tabs and published
 * guides. Never normalize a Flight/API request, landing redirect, unknown
 * page, or cross-origin request to an HTML document. */
export function localFirstDocumentPath(req: DocumentFallbackRequestShape, published: ReadonlySet<string>): string | null {
  if (req.mode !== "navigate" || (req.destination !== "" && req.destination !== "document")) return null;
  try {
    const url = new URL(req.url, req.origin);
    if (url.origin !== req.origin) return null;
    const path = url.pathname;
    if (published.has(path)) return path;
    // App tabs and public city landing pages; retain root legacy redirects.
    return isLocalAppDocumentPath(path) ? path : null;
  } catch { return null; }
}

/** True for same-origin full-document navigations to a published station or line guide. */
export function isGuideNavigationRequest(req: DocumentFallbackRequestShape): boolean {
  if (req.mode !== "navigate") return false;
  if (req.destination !== "" && req.destination !== "document") return false;
  try {
    const url = new URL(req.url, req.origin);
    return url.origin === req.origin && isGuideDocumentPath(url.pathname);
  } catch {
    return false;
  }
}

/** Canonical cache URL for a visited guide (strips query/hash so EN/FA share one entry). */
export function canonicalGuideCacheUrl(reqUrl: string, origin: string): string | null {
  try {
    const url = new URL(reqUrl, origin);
    if (url.origin !== origin || !isGuideDocumentPath(url.pathname)) return null;
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

/** Only store clean 200 same-origin HTML responses in the visited-guide cache. */
export function isCacheableGuideResponse(res: {
  status: number;
  type: string;
  redirected: boolean;
  contentType: string | null;
}): boolean {
  if (res.status !== 200 || res.redirected) return false;
  if (res.type !== "basic" && res.type !== "default") return false;
  return Boolean(res.contentType?.toLowerCase().includes("text/html"));
}

/**
 * Deterministic build-scoped cache name for visited guides.
 *
 * Hashes the immutable `/_next/static/*` build entries in the SW manifest
 * (which include Next's build-specific `_buildManifest.js` and hashed chunks),
 * so every new deployment rotates the guide cache automatically while
 * identical client builds keep previously visited guides intact.
 */
export function guideCacheNameForManifest(
  entries: readonly (string | { url: string; revision?: string | null })[],
): string {
  const tokens: string[] = [];
  for (const entry of entries) {
    const url = typeof entry === "string" ? entry : entry.url;
    if (url.startsWith("/_next/static/")) {
      tokens.push(url);
    }
  }
  tokens.sort();
  let hash = 0x811c9dc5;
  for (const token of tokens) {
    for (let i = 0; i < token.length; i++) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= 0x0a;
    hash = Math.imul(hash, 0x01000193);
  }
  return `${GUIDE_CACHE_PREFIX}${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

/** True for obsolete visited-guide caches that should be deleted on SW activate. */
export function isStaleGuideCacheName(name: string, activeCacheName: string): boolean {
  return (
    name !== activeCacheName &&
    (name === "metto-guides" || name.startsWith(GUIDE_CACHE_PREFIX))
  );
}
