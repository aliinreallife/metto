import { CITY_LINES, CITY_STATIONS, CITY_EDGES, type CityStation } from "./city-catalog";
import { getUntimedCityPlanner } from "./city-previews";
import { getCityMeta, type CityId } from "./cities";
import { ROUTES } from "./metro/routes";
import { SEGMENTS } from "./metro/segments";
import { cityStationSeoPath } from "./station-seo";

export type LineGuide = {
  city: CityId;
  number: string;
  color: string;
  onColor: string;
  timing: boolean;
  groups: { id: string; stations: { id: string; name: CityStation["names"]; localId: string; href: string | null; transfers: string[] }[] }[];
};

export function lineSeoPath(city: CityId, number: string) {
  return `/${city}/lines/${number}`;
}

const stationById = new Map(CITY_STATIONS.map(station => [station.id, station]));

// Preserve the source's route/branch boundaries. Split at unavailable track;
// an operational pass-through station may be omitted from the boarding list,
// but never turn an unavailable track into a passenger connection.
function operationalGroups(
  stops: readonly { id: string; boardable: boolean }[],
  connected: (a: string, b: string) => boolean,
  lineId: string,
): LineGuide["groups"][number]["stations"][] {
  const groups: LineGuide["groups"][number]["stations"][] = [];
  let group: LineGuide["groups"][number]["stations"] = [];
  function flush() {
    if (group.length >= 2) groups.push(group);
    group = [];
  }
  stops.forEach((stop, index) => {
    if (index > 0 && !connected(stops[index - 1].id, stop.id)) flush();
    const station = stationById.get(stop.id);
    if (!stop.boardable || !station || station.status !== "operational" || !station.operationalLineIds.includes(lineId)) return;
    const meta = getCityMeta(station.cityId)!;
    group.push({
      id: station.id, name: station.names, localId: station.localId,
      href: meta.timing ? cityStationSeoPath(station.cityId, station.localId) : null,
      transfers: station.operationalLineIds.filter(id => id !== lineId).map(id => id.split(":").at(-1)!),
    });
  });
  flush();
  return groups;
}

export function buildLineGuides(cityIds: readonly CityId[]): LineGuide[] {
  return CITY_LINES.flatMap(line => {
    const meta = getCityMeta(line.cityId)!;
    if (!cityIds.includes(line.cityId) || meta.release !== "public") return [];
    const number = line.id.split(":").at(-1)!;
    if (!/^\d+$/.test(number)) return [];
    const groups: LineGuide["groups"] = [];
    if (line.cityId === "tehran") {
      for (const route of ROUTES.filter(route => route.lineId === Number(number))) {
        const tracks = SEGMENTS.filter(segment => segment.routeId === route.id && segment.status === "operational");
        const stops = route.stops.map(stop => ({ id: `tehran:station:${stop.stationId}`, boardable: stop.status === "operational" }));
        const chains = operationalGroups(stops, (a, b) => tracks.some(track => {
          const from = `tehran:station:${track.from}`, to = `tehran:station:${track.to}`;
          return (a === from && b === to) || (a === to && b === from);
        }), line.id);
        chains.forEach((stations, i) => groups.push({ id: `${route.id}:${i}`, stations }));
      }
    } else {
      const planner = getUntimedCityPlanner(line.cityId);
      const tracks = CITY_EDGES.filter(edge => edge.lineId === line.id && edge.status === "operational");
      const stops = (planner?.getLineStationIds(line.id) ?? []).map(id => ({ id, boardable: true }));
      operationalGroups(stops, (a, b) => tracks.some(track =>
        (track.from === a && track.to === b) || (track.from === b && track.to === a)), line.id)
        .forEach((stations, i) => groups.push({ id: `${line.id}:${i}`, stations }));
    }
    if (!groups.length) return [];
    return [{ city: line.cityId, number, color: line.color, onColor: line.onColor, timing: meta.timing, groups }];
  });
}
