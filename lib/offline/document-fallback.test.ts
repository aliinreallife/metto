import { describe, expect, it } from "vitest";
import {
  CANONICAL_STATIC_DOCS,
  canonicalDocFallbackFor,
  isCanonicalStaticDoc,
  guidePathsFromManifest,
  guideDocFallbackFor,
  localFirstDocumentPath,
} from "./document-fallback";

const ORIGIN = "https://metto.ir";

function nav(url: string, mode = "navigate", destination = "document") {
  return { mode, destination, url, origin: ORIGIN };
}

describe("isCanonicalStaticDoc", () => {
  it("matches exactly the six static documents", () => {
    expect(CANONICAL_STATIC_DOCS.slice(0, 5)).toEqual(["/", "/route", "/map", "/stations", "/nearby"]);
    for (const p of ["/", "/route", "/map", "/stations", "/nearby"]) {
      expect(isCanonicalStaticDoc(p)).toBe(true);
    }
    for (const p of ["/tehran", "/tehran/map", "/tehran/route", "/tehran/stations", "/tehran/nearby", "/cities", "/cities/map", "/mashhad/map", "/isfahan", "/isfahan/map", "/isfahan/route", "/isfahan/stations", "/isfahan/nearby"]) {
      expect(isCanonicalStaticDoc(p)).toBe(true);
      expect(canonicalDocFallbackFor(p as `/${string}`, nav(`${ORIGIN}${p}?lang=en`))).toBe(p);
    }
  });

  it("rejects everything else", () => {
    for (const p of [
      "/map/",
      "/stations/123",
      "/api/route",
      "/api/holidays",
      "/manifest.webmanifest",
      "/schedule-data.json",
      "/holidays.json",
      "",
      "map",
    ]) {
      expect(isCanonicalStaticDoc(p)).toBe(false);
    }
  });
});

describe("canonicalDocFallbackFor", () => {
  it("maps query-bearing navigations to their canonical document", () => {
    expect(
      canonicalDocFallbackFor("/map", nav(`${ORIGIN}/map?from=ahang&to=aliabad`)),
    ).toBe("/map");
    expect(
      canonicalDocFallbackFor(
        "/nearby",
        nav(`${ORIGIN}/nearby?from=tajrish&to=tehran-sadeghiyeh&x=1`),
      ),
    ).toBe("/nearby");
    expect(
      canonicalDocFallbackFor("/stations", nav(`${ORIGIN}/stations?from=ahang`)),
    ).toBe("/stations");
    expect(
      canonicalDocFallbackFor("/", nav(`${ORIGIN}/?lang=en`)),
    ).toBe("/");
    expect(
      canonicalDocFallbackFor("/route", nav(`${ORIGIN}/route?from=ahang&to=aliabad`)),
    ).toBe("/route");
  });

  it("never cross-matches another known page (no / fallback for /map)", () => {
    expect(
      canonicalDocFallbackFor("/", nav(`${ORIGIN}/map?from=ahang`)),
    ).toBeNull();
    expect(
      canonicalDocFallbackFor("/map", nav(`${ORIGIN}/stations?from=ahang`)),
    ).toBeNull();
  });

  it("rejects non-navigations: RSC, prefetch, subresources, API", () => {
    // RSC/Flight payload (fetch destination is empty, mode is cors).
    expect(
      canonicalDocFallbackFor(
        "/map",
        nav(`${ORIGIN}/map?from=ahang`, "cors", ""),
      ),
    ).toBeNull();
    // Prefetch-style request.
    expect(
      canonicalDocFallbackFor(
        "/map",
        nav(`${ORIGIN}/map?from=ahang`, "no-cors", ""),
      ),
    ).toBeNull();
    expect(
      canonicalDocFallbackFor("/map", nav(`${ORIGIN}/map`, "navigate", "image")),
    ).toBeNull();
    expect(
      canonicalDocFallbackFor("/api/route", nav(`${ORIGIN}/api/route?from=ahang`)),
    ).toBeNull();
  });

  it("rejects cross-origin and malformed URLs", () => {
    expect(
      canonicalDocFallbackFor("/map", {
        ...nav(`${ORIGIN}/map`),
        url: "https://evil.example/map?from=ahang",
      }),
    ).toBeNull();
    expect(
      canonicalDocFallbackFor("/map", nav("::not-a-url::")),
    ).toBeNull();
  });
});

describe("published offline guides", () => {
  it("uses only actual same-origin generated guide documents", () => {
    const list = guidePathsFromManifest([
      {url:"/tehran/stations/tajrish"}, "/tehran/lines/1", "/isfahan/stations/qods",
      "/tehran/stations/directory", "/tehran/stations", "/api/route",
      "/tehran/lines/9.rsc", "https://example.com/tehran/lines/2",
    ], ORIGIN);
    expect(list).toEqual(["/isfahan/stations/qods", "/tehran/lines/1", "/tehran/stations/tajrish"]);
    const published = new Set(list);
    expect(guideDocFallbackFor("/tehran/lines/1", nav(ORIGIN+"/tehran/lines/1?lang=en"), published)).toBe("/tehran/lines/1");
    expect(guideDocFallbackFor("/tehran/lines/9", nav(ORIGIN+"/tehran/lines/9"), published)).toBeNull();
    expect(guideDocFallbackFor("/tehran/lines/1", nav(ORIGIN+"/tehran/lines/1", "cors", ""), published)).toBeNull();
    expect(guideDocFallbackFor("/tehran/lines/1", nav("https://example.com/tehran/lines/1"), published)).toBeNull();
  });
});

describe("local-first document lookup", () => {
  const published = new Set(["/tehran/stations/tajrish", "/tehran/lines/1"]);
  it("uses the matching active-version document without losing query state", () => {
    expect(localFirstDocumentPath(nav(ORIGIN+"/tehran/stations/tajrish?lang=en"), published)).toBe("/tehran/stations/tajrish");
    expect(localFirstDocumentPath(nav(ORIGIN+"/map?from=ahang&to=aliabad"), published)).toBe("/map");
    expect(localFirstDocumentPath(nav(ORIGIN+"/tabriz/route?lang=en"), published)).toBe("/tabriz/route");
    expect(localFirstDocumentPath(nav(ORIGIN+"/cities?lang=en"), published)).toBe("/cities");
    for (const city of ["tehran", "isfahan", "tabriz", "mashhad"]) {
      expect(localFirstDocumentPath(nav(ORIGIN+"/"+city+"?lang=en"), published)).toBe("/"+city);
    }
  });
  it("excludes Flight, APIs, missing guides, other origins and legacy landing redirects", () => {
    for (const request of [
      nav(ORIGIN+"/tehran/lines/1?_rsc=abc", "cors", ""),
      nav(ORIGIN+"/api/connectivity"),
      nav(ORIGIN+"/tehran/stations/unknown"),
      nav("https://example.com/tehran/lines/1"),
      nav(ORIGIN+"/?from=ahang&to=aliabad"),
    ]) expect(localFirstDocumentPath(request, published)).toBeNull();
  });
});
