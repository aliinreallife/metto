/** Preserve obsolete immutable Next assets before an early worker takeover.
 * Never copy documents, RSC payloads, timetable data or API responses.
 * If storage fails or the previous build exceeds our bounded budget, leave
 * the update waiting rather than risk breaking an open old page. */
export const UPDATE_STATIC_CACHE = "metto-update-static";
export const MAX_RETAINED_STATIC = 512;

/** Vercel's deployment query and Serwist's revision are cache metadata,
 * not part of an immutable hashed asset's identity. Other queries never
 * participate in compatibility cache lookups. */
export function retainedStaticKey(raw: string, origin: string): string | null {
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin || !url.pathname.startsWith("/_next/static/")) return null;
    if ([...url.searchParams.keys()].some(key => key !== "__WB_REVISION__" && key !== "dpl")) return null;
    url.search = "";
    url.hash = "";
    return url.href;
  } catch { return null; }
}

export async function preservePreviousStatic(
  storage: CacheStorage,
  origin: string,
  currentUrls: readonly string[],
): Promise<boolean> {
  const current = new Set(currentUrls.map(url => new URL(url, origin).pathname));
  try {
    const candidates = new Map<string, { cache: Cache; request: Request }>();
    for (const name of await storage.keys()) {
      if (!name.startsWith("serwist-precache-") && !name.startsWith("metto-v")) continue;
      const cache = await storage.open(name);
      for (const request of await cache.keys()) {
        const url = retainedStaticKey(request.url, origin);
        if (!url || current.has(new URL(url).pathname)) continue;
        candidates.set(url, { cache, request });
      }
    }
    if (candidates.size > MAX_RETAINED_STATIC) return false;
    const retained = await storage.open(UPDATE_STATIC_CACHE);
    // Remove only older compatibility assets, never the current active
    // precache. Make room before copying so quota failure is fail-safe.
    const existing = await retained.keys();
    const older = existing.filter(key => !candidates.has(key.url));
    const excess = Math.max(0, older.length + candidates.size - MAX_RETAINED_STATIC);
    for (const key of older.slice(0, excess)) await retained.delete(key);
    for (const [url, { cache, request }] of candidates) {
      const response = await cache.match(request);
      if (!response?.ok || response.redirected || response.type === "opaque") return false;
      await retained.put(url, response);
    }
    return true;
  } catch {
    return false;
  }
}
