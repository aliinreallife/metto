// Server-side passenger destination projection. Do not change route topology.
import { buildLineGuides, networkLineSummaries as physicalSummaries, type NetworkLineSummary } from "./line-seo";
import { getTehranStationDirectionsSync } from "./station-seo-timetable";
import type { CityId } from "./cities";

export function networkLineSummaries(city: CityId): NetworkLineSummary[] {
  const summaries = physicalSummaries(city);
  if (city !== "tehran") return summaries;
  const guides = buildLineGuides([city]);
  return summaries.map(summary => {
    const guide = guides.find(g => g.number === summary.number)!;
    const main = guide.groups.reduce((a, b) => a.stations.length >= b.stations.length ? a : b);
    const stations = main.stations;
    const number = Number(summary.number);
    // Operator announcements distinguish the Golshahr service from Hashtgerd.
    if (number === 5) {
      const east = stations.find(s => s.localId === "tehran-sadeghiyeh");
      const west = stations.find(s => s.localId === "golshahr");
      if (east && west) return {
        ...summary, first: east.name, last: west.name,
        serviceNote: { fa: "ادامه به هشتگرد از گلشهر", en: "Hashtgerd extension from Golshahr" },
      };
    }
    // Select the widest reciprocally scheduled pair in the main section.
    // Physical extensions and isolated short turns are not preferred.
    const destinations = stations.map(s => new Set(getTehranStationDirectionsSync(s.localId)
      .filter(d => d.line === number).map(d => d.destinationId)));
    for (let span = stations.length - 1; span > 0; span--) {
      for (let i = 0; i + span < stations.length; i++) {
        const j = i + span;
        if (destinations[i].has(stations[j].localId) && destinations[j].has(stations[i].localId)) {
          return { ...summary, first: stations[i].name, last: stations[j].name };
        }
      }
    }
    // No reciprocal evidence: retain physical overview, not a through-train claim.
    return summary;
  });
}
