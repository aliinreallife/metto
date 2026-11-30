// Passenger-facing main-service terminal labels for network directory cards.
// Overrides are evidence-backed and deliberately do not alter the graph,
// station names, timetable destinations, or the line page's station list.
import { buildLineGuides, networkLineSummaries as physicalSummaries, type NetworkLineSummary } from "./line-seo";
import type { CityId } from "./cities";

import { TEHRAN_MAIN_SERVICE_TERMINALS } from "./passenger-direction";

export function networkLineSummaries(city: CityId): NetworkLineSummary[] {
  const summaries = physicalSummaries(city);
  if (city !== "tehran") return summaries;
  const guides = buildLineGuides([city]);
  return summaries.map(summary => {
    const terminals = TEHRAN_MAIN_SERVICE_TERMINALS[summary.number];
    if (!terminals) return summary;
    const stations = guides.find(g => g.number === summary.number)?.groups.flatMap(g => g.stations) ?? [];
    const first = stations.find(s => s.localId === terminals[0]);
    const last = stations.find(s => s.localId === terminals[1]);
    return first && last ? { ...summary, first: first.name, last: last.name } : summary;
  });
}
