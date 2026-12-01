import { describe, expect, it, vi } from "vitest";
import { MAX_RETAINED_STATIC, preservePreviousStatic, retainedStaticKey, UPDATE_STATIC_CACHE } from "./update-compat";

const origin = "https://metto.test";
function cacheWith(entries: string[]) {
  const responses = new Map(entries.map(path => [new URL(path, origin).href, new Response(path)]));
  const cache = {
    keys: vi.fn(async () => [...responses.keys()].map(url => new Request(url))),
    match: vi.fn(async (key: Request | string) => responses.get(typeof key === "string" ? new URL(key, origin).href : key.url)),
    put: vi.fn(async (key: Request | string, response: Response) => {
      responses.set(typeof key === "string" ? new URL(key, origin).href : key.url, response);
    }),
    delete: vi.fn(async (key: Request | string) => responses.delete(typeof key === "string" ? new URL(key, origin).href : key.url)),
  };
  return { cache, responses };
}
function storageWith(old: string[], retained: string[] = []) {
  const precache = cacheWith(old);
  const compatibility = cacheWith(retained);
  const names = new Map([["serwist-precache-v2-https://metto.test/", precache.cache], [UPDATE_STATIC_CACHE, compatibility.cache]]);
  const storage = {
    keys: vi.fn(async () => [...names.keys()]),
    open: vi.fn(async (name: string) => {
      const cache = names.get(name);
      if (!cache) throw new Error("unexpected cache");
      return cache;
    }),
  } as unknown as CacheStorage;
  return { storage, precache, compatibility };
}

describe("safe offline worker update compatibility", () => {
  it("normalizes only known immutable asset query parameters", () => {
    expect(retainedStaticKey("/_next/static/chunks/old.js?dpl=dpl_test", origin)).toBe(origin + "/_next/static/chunks/old.js");
    expect(retainedStaticKey("/_next/static/chunks/old.js?token=secret", origin)).toBeNull();
    expect(retainedStaticKey("/stations?dpl=dpl_test", origin)).toBeNull();
  });
  it("copies only obsolete same-origin static assets, without copying documents or shared chunks", async () => {
    const { storage, compatibility, precache } = storageWith([
      "/_next/static/chunks/old.js?__WB_REVISION__=abc",
      "/_next/static/chunks/shared.js",
      "/_next/static/chunks/private.js?token=ignored",
      "/stations?__WB_REVISION__=old",
      "/schedule-data.json",
      "https://other.test/_next/static/chunks/other.js",
    ]);
    expect(await preservePreviousStatic(storage, origin, ["/_next/static/chunks/shared.js"])).toBe(true);
    expect([...compatibility.responses.keys()]).toEqual([origin + "/_next/static/chunks/old.js"]);
    expect(precache.cache.delete).not.toHaveBeenCalled();
    expect(precache.responses.size).toBe(6);
  });

  it("leaves the old controller eligible to stay active on retention failure", async () => {
    const { storage, compatibility, precache } = storageWith(["/_next/static/chunks/old.js"]);
    compatibility.cache.put.mockRejectedValueOnce(new Error("quota exceeded"));
    expect(await preservePreviousStatic(storage, origin, [])).toBe(false);
    expect(precache.responses.size).toBe(1);
  });

  it("does not partially preserve an over-budget active build", async () => {
    const { storage, compatibility } = storageWith(Array.from({ length: MAX_RETAINED_STATIC + 1 }, (_, i) => `/_next/static/chunks/old-${i}.js`));
    expect(await preservePreviousStatic(storage, origin, [])).toBe(false);
    expect(compatibility.cache.put).not.toHaveBeenCalled();
  });

  it("bounds retained assets while keeping the immediately previous build", async () => {
    const { storage, compatibility } = storageWith(["/_next/static/chunks/old.js"], Array.from({length: MAX_RETAINED_STATIC}, (_, i) => `/_next/static/chunks/retired-${i}.js`));
    expect(await preservePreviousStatic(storage, origin, [])).toBe(true);
    expect(compatibility.responses.size).toBe(MAX_RETAINED_STATIC);
    expect(compatibility.responses.has(origin + "/_next/static/chunks/old.js")).toBe(true);
    expect(compatibility.responses.has(origin + "/_next/static/chunks/retired-0.js")).toBe(false);
  });
});
