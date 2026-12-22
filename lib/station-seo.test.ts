import { describe, expect, it } from "vitest";
import { buildStationGuideModel } from "./station-guide-model";
import { STATIONS } from "./metro/stations";
import { getOperationalStationLines } from "./metro/selectors";
import {
  SEO_STATIONS, absoluteSeoUrl, SEO_CITY_STATIONS, getSeoCityStation, stationPosition,
  breadcrumbsJsonLd, getSeoStation, safeJsonLd,
  stationBreadcrumbs, stationJsonLd, stationPageJsonLd, stationSeoPath,
} from "./station-seo";

describe("indexable Tehran station guides", () => {
  it("uses only canonical, operational and boardable stations", () => {
    expect(SEO_STATIONS.length).toBeGreaterThan(100);
    expect(new Set(SEO_STATIONS.map(station => station.id)).size).toBe(SEO_STATIONS.length);
    for (const station of SEO_STATIONS) {
      expect(station.status).toBe("operational");
      expect(getOperationalStationLines(station.id).length).toBeGreaterThan(0);
      expect(getSeoStation(station.id)).toBe(station);
      expect(stationSeoPath(station.id)).toMatch(/^\/tehran\/stations\/[a-z0-9-]+$/);
    }
    for (const station of STATIONS.filter(station => station.status !== "operational")) {
      expect(getSeoStation(station.id)).toBeUndefined();
    }
    expect(getSeoStation("directory")).toBeUndefined();
    expect(getSeoStation("not-a-station")).toBeUndefined();
  });

  it("produces truthful, discoverable schema and navigation", () => {
    const station = getSeoStation("tajrish");
    expect(station).toBeDefined();
    const schema = stationJsonLd(station!);
    expect(schema).toMatchObject({
      "@type": "SubwayStation",
      name: "تجریش",
      url: "https://metto.ir/tehran/stations/tajrish",
      address: { "@type": "PostalAddress", addressLocality: "تهران", addressCountry: "IR" },
      containedInPlace: { "@type": "City", name: "تهران", alternateName: "Tehran" },
      geo: {
        "@type": "GeoCoordinates",
        latitude: station!.location.lat,
        longitude: station!.location.lng,
      },
    });
    const page = stationPageJsonLd(station!);
    expect(page).toMatchObject({
      "@type": "WebPage",
      "mainEntity": { "@id": "https://metto.ir/tehran/stations/tajrish#station" },
      "isPartOf": { "@id": "https://metto.ir/#website" },
    });
    const visiblePath = stationBreadcrumbs(station!);
    expect(visiblePath).toEqual([
      { name: "مترو تهران", href: "/tehran" },
      { name: "ایستگاه‌های مترو تهران", href: "/stations" },
      { name: "تجریش", href: "/tehran/stations/tajrish" },
    ]);
    const crumbs = breadcrumbsJsonLd([
      { name: "متو", href: "/" },
      { name: "ایستگاه‌ها", href: "/stations" },
    ]);
    expect(crumbs.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "متو", item: "https://metto.ir" },
      { "@type": "ListItem", position: 2, name: "ایستگاه‌ها", item: absoluteSeoUrl("/stations") },
    ]);
  });

  it("escapes markup injected into JSON-LD text", () => {
    const json = safeJsonLd({ name: "</script><script>evil()</script>" });
    expect(json).not.toContain("<");
    expect(JSON.parse(json).name).toContain("</script>");
  });
});

describe("station answers", () => {
  it("does not use the network name as a suburban station address", () => {
    for (const id of ["karaj", "mohammadshahr", "golshahr", "shahr-e-parand"]) {
      const station = getSeoStation(id)!;
      const schema = stationJsonLd(station);
      expect(schema.address).not.toHaveProperty("addressLocality");
      expect(schema).not.toHaveProperty("containedInPlace");
      expect(schema.geo.latitude).toBe(station.location.lat);
      expect(stationPageJsonLd(station).name).toBe("ایستگاه مترو " + station.name.fa);
    }
  });

  it("describes adjacent stops, transfers and branches without inventing connections", () => {
    const position = (id: string, lang: "fa" | "en") => {
      const station = getSeoCityStation("tehran", id)!;
      return stationPosition(station, buildStationGuideModel(station), lang);
    };
    expect(position("karaj", "fa")).toContain("بین ایستگاه‌های اتمسفر و محمدشهر");
    expect(position("shahid-haghani", "fa")).toContain("خط ۱ مترو تهران");
    expect(position("tehran-sadeghiyeh", "en")).toContain("change between Tehran Metro lines 2 and 5");
    expect(position("shahed-baghershahr", "en")).not.toContain("between");
    expect(position("tajrish", "fa")).not.toContain("بین");
    for (const station of SEO_CITY_STATIONS) {
      const model = buildStationGuideModel(station);
      for (const lang of ["fa", "en"] as const) {
        const answer = stationPosition(station, model, lang);
        expect(answer).toContain(station.names[lang]);
        expect(answer).not.toContain("undefined");
      }
    }
  });
});
