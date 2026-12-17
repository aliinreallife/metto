import { describe, expect, it } from "vitest";
import { buildLineGuides, lineRiderGuide, lineSeoPath, networkLineSummaries as physicalSummaries } from "./line-seo";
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

describe("Tehran line rider guide", () => {
  const guides = buildLineGuides(["tehran", "mashhad", "isfahan", "tabriz"]);
  const line = (number: string) => guides.find(guide => guide.city === "tehran" && guide.number === number)!;
  const links = (number: string, published = guides) =>
    lineRiderGuide(line(number), published)?.paragraphs.flat().flatMap(part => part.href ? [part.href] : []);

  it("links the related station and transfer guides, including links into Lines 1 and 5 from Line 2", () => {
    expect(links("1")).toEqual(["/tehran/stations/shahed-baghershahr", "/tehran/lines/2"]);
    expect(links("2")).toEqual(["/tehran/lines/1", "/tehran/lines/5"]);
    expect(links("5")).toEqual(["/tehran/stations/karaj", "/tehran/lines/2", "/tehran/lines/4"]);
    expect(links("2", guides.filter(guide => guide !== line("5")))).toEqual(["/tehran/lines/1"]);
    for (const guide of guides.filter(guide => guide.city !== "tehran" || !["1", "2", "5"].includes(guide.number))) {
      expect(lineRiderGuide(guide, guides)).toBeUndefined();
    }
  });

  it("matches the main, short-turn and branch destinations in the bundled timetable", () => {
    function destinations(stationId: string, line: number) {
      return [...new Set(getTehranStationDirectionsSync(stationId)
        .filter(direction => direction.line === line)
        .map(direction => direction.destinationId))].sort();
    }
    expect(destinations("tajrish", 1)).toEqual(["kahrizak", "shahr-e-rey"]);
    expect(destinations("shahed-baghershahr", 1)).toContain("shahr-e-parand");
    expect(destinations("tehran-sadeghiyeh", 5)).toEqual(["golshahr"]);
    expect(destinations("karaj", 5)).toEqual(["golshahr", "tehran-sadeghiyeh"]);
  });
});

describe("network explorer service destinations", () => {
  it("shows Golshahr on line 5 but retains the complete physical network", () => {
    const card = networkLineSummaries("tehran").find(s => s.number === "5")!;
    const line = buildLineGuides(["tehran"]).find(g => g.number === "5")!;
    expect(card.last.fa).toBe("گلشهر");
    expect(line.groups.flatMap(group => group.stations).some(s => s.localId === "shahid-sepahbod-qasem-soleimani")).toBe(true);
    expect(getTehranStationDirectionsSync("tehran-sadeghiyeh").some(d => d.line === 5 && d.destinationId === "golshahr")).toBe(true);
  });
});

 it("only overrides verified main-service terminal labels for Tehran lines 5 and 6", () => {
  const actual = networkLineSummaries("tehran");
  const baseline = physicalSummaries("tehran");
  for (const line of actual) {
    const original = baseline.find(s => s.number === line.number)!;
    if (line.number !== "5" && line.number !== "6") expect(line).toEqual(original);
    expect(line.count).toBe(original.count);
    expect(line.sections).toBe(original.sections);
  }
  const six = actual.find(s => s.number === "6")!;
  expect(six.last).toEqual(CITY_STATIONS.find(s => s.id === "tehran:station:shohada-ye-dowlat-abad")!.names);
  expect(getTehranStationDirectionsSync("kouhsar").some(d => d.line === 6 && d.destinationId === "shohada-ye-dowlat-abad")).toBe(true);
});
