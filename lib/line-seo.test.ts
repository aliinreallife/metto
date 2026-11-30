import { describe, expect, it } from "vitest";
import { buildLineGuides, lineSeoPath } from "./line-seo";
import { CITY_STATIONS } from "./city-catalog";
import { getSeoCityStation } from "./station-seo";
import sitemap from "../app/sitemap";
import { networkLineSummaries } from "./network-line-summaries";
import { getTehranStationDirectionsSync } from "./station-seo-timetable";

describe("metro line SEO", () => {
  const guides = buildLineGuides(["tehran", "mashhad", "isfahan", "tabriz"]);
  it("publishes unique line pages and only boardable stations in their own city", () => {
    expect(guides.length).toBeGreaterThanOrEqual(9);
    expect(new Set(guides.map(g => lineSeoPath(g.city, g.number))).size).toBe(guides.length);
    for (const guide of guides) for (const group of guide.groups) {
      expect(group.stations.length).toBeGreaterThanOrEqual(2);
      expect(new Set(group.stations.map(s => s.id)).size).toBe(group.stations.length);
      for (const stop of group.stations) {
        const station = CITY_STATIONS.find(s => s.id === stop.id)!;
        expect(station.cityId).toBe(guide.city);
        expect(station.status).toBe("operational");
        expect(station.operationalLineIds).toContain(`${guide.city}:line:${guide.number}`);
        if (stop.href) expect(getSeoCityStation(guide.city, stop.localId)).toBeDefined();
      }
    }
  });
  it("preserves Tehran branches and does not invent Mashhad schedules or station guides", () => {
    const line = guides.find(g => g.city === "tehran" && g.number === "1")!;
    expect(line.groups.length).toBeGreaterThan(1);
    for (const guide of guides.filter(g => g.city === "mashhad")) {
      expect(guide.timing).toBe(false);
      expect(guide.groups.every(group => group.stations.every(s => s.href === null))).toBe(true);
    }
  });
  it("honors city availability and lists canonical line URLs in the sitemap", () => {
    expect(buildLineGuides(["tehran"]).every(g => g.city === "tehran")).toBe(true);
    const urls = sitemap().map(entry => entry.url);
    for (const guide of buildLineGuides(["tehran"])) {
      expect(urls).toContain("https://metto.ir" + lineSeoPath(guide.city, guide.number));
    }
    expect(new Set(urls).size).toBe(urls.length);
  });
});

describe("network explorer service destinations", () => {
  it("shows Golshahr on line 5 but retains the complete physical network", () => {
    const card = networkLineSummaries("tehran").find(s => s.number === "5")!;
    const line = buildLineGuides(["tehran"]).find(g => g.number === "5")!;
    expect(card.last.fa).toBe("گلشهر");
    expect(card.serviceNote?.fa).toContain("هشتگرد");
    expect(line.groups.flatMap(group => group.stations).some(s => s.localId === "shahid-sepahbod-qasem-soleimani")).toBe(true);
    expect(getTehranStationDirectionsSync("tehran-sadeghiyeh").some(d => d.line === 5 && d.destinationId === "golshahr")).toBe(true);
  });
});
