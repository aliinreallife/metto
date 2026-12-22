// Build-time station summaries for crawlable HTML. This Node-only module is
// imported from the static station page, NEVER from client components.
// It reads the same bundled timetable file as Metto's offline bootstrap.
// The client uses the latest validated schedule when that becomes available.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { DayType, LineScheduleData } from "./schedule-data";
import { canShowGuideTimes } from "./station-guide-timing";
import { parseServiceTimeToMinutes } from "./tehran-time";
import { canBoardAtStation, resolveStationId } from "./metro/selectors";
import { regionalServicePatterns, regionalStationDepartures, type RegionalTimedCity } from "./regional-station-schedules";

export type StationServiceDaySummary = {
  count: number;
  first: string;
  last: string;
};
export type DirectionSummary = StationServiceDaySummary & { line: number; direction: string };
export type TehranDaySummary = StationServiceDaySummary & { byDestination: DirectionSummary[] };
export type StationTimetableSummary = Partial<Record<DayType, TehranDaySummary>>;

const DAY_TYPES: DayType[] = ["saturday_wednesday", "thursday", "friday"];

let bundledSummaryCache: Map<string, StationTimetableSummary> | null = null;
let bundledDirectionsCache: Map<string, { line: number; destinationId: string; nextStopId: string }[]> | null = null;

function readBundledSummaries(): Map<string, StationTimetableSummary> {
  const raw = readFileSync(path.join(process.cwd(), "public", "schedule-data.json"), "utf8");
  const data: LineScheduleData[] = JSON.parse(raw);
  const aggregate = new Map<string, StationTimetableSummary>();
  const destinations = new Map<string, Map<string, { line: number; destinationId: string; nextStopId: string }>>();

  // The same clock strings repeat across many trains and service days.
  const minutes = new Map<string, number>();
  function minute(time: string) {
    const cached = minutes.get(time);
    if (cached !== undefined) return cached;
    const value = parseServiceTimeToMinutes(time);
    minutes.set(time, value);
    return value;
  }
  function addDeparture(summary: StationServiceDaySummary, time: string) {
    summary.count++;
    if (minute(time) < minute(summary.first)) summary.first = time;
    if (minute(time) > minute(summary.last)) summary.last = time;
  }

  for (const group of data) {
    for (const train of group.trains) {
      if (!DAY_TYPES.includes(train.dayType)) continue;
      // Terminal arrivals are not departures. Metto's getAllDepartures
      // similarly excludes the last stop and stations where boarding is closed.
      const destinationId = resolveStationId(train.stops.at(-1)?.stationId ?? "");
      if (!destinationId) continue;
      const seen = new Set<string>();
      for (const [stopIndex, stop] of train.stops.entries()) {
        if (stopIndex === train.stops.length - 1) continue;
        const stationId = resolveStationId(stop.stationId);
        if (!stationId || stationId === destinationId || seen.has(stationId)) continue;
        if (!canBoardAtStation(stationId, train.line) || !canShowGuideTimes(stationId, train.line)) continue;
        seen.add(stationId);
        // A direction must be an actual last stop reached by a scheduled train,
        // not a planned geographic endpoint or an arrival at this station.
        const nextStopId = resolveStationId(train.stops[stopIndex + 1]?.stationId ?? "");
        if (nextStopId) {
          const byLine = destinations.get(stationId) ?? new Map();
          byLine.set(`${train.line}:${destinationId}:${nextStopId}`, {
            line: train.line, destinationId, nextStopId,
          });
          destinations.set(stationId, byLine);
        }
        const days: StationTimetableSummary = aggregate.get(stationId) ?? {};
        const day = days[train.dayType] ??= { count: 0, first: stop.time, last: stop.time, byDestination: [] };
        addDeparture(day, stop.time);
        // Short turns may share a platform but have different last trains.
        let row = day.byDestination.find(item => item.line === train.line && item.direction === destinationId);
        if (!row) {
          row = { line: train.line, direction: destinationId, count: 0, first: stop.time, last: stop.time };
          day.byDestination.push(row);
        }
        addDeparture(row, stop.time);
        aggregate.set(stationId, days);
      }
    }
  }

  bundledDirectionsCache = new Map([...destinations].map(([id, values]) => [
    id, [...values.values()].sort((a,b) => a.line - b.line || a.destinationId.localeCompare(b.destinationId)),
  ]));

  return aggregate;
}

/** Synchronous cached data avoids suspending the static station render.
 * Missing/corrupt data fails soft; never guess timetable facts. */
export function getStationTimetableSummarySync(
  stationId: string,
): StationTimetableSummary | null {
  try {
    bundledSummaryCache ??= readBundledSummaries();
    return bundledSummaryCache.get(stationId) ?? null;
  } catch {
    return null;
  }
}

/** Retain the async API used in unit tests and other non-rendering callers. */
export async function getStationTimetableSummary(
  stationId: string,
): Promise<StationTimetableSummary | null> {
  return getStationTimetableSummarySync(stationId);
}

/** Source-backed SEO summaries for the city-specific published timetable.
 * These use the same adapter as the expanded, interactive station timetable. */
export function getRegionalStationTimetableSummarySync(
  city: RegionalTimedCity, stationId: string,
): Record<string, StationServiceDaySummary> {
  return Object.fromEntries(regionalServicePatterns(city).flatMap(pattern => {
    const departures = regionalStationDepartures(city, stationId, pattern.id);
    return departures.length ? [[pattern.id, {
      count: departures.length,
      first: departures[0].time,
      last: departures[departures.length - 1].time,
    }]] : [];
  }));
}

/** Actual scheduled train destination terminals for a Tehran boarding stop.
 * Union of published service-day patterns; the timetable determines whether
 * a particular destination has departures on a selected day. */
export function getTehranStationDirectionsSync(
  stationId: string,
): { line: number; destinationId: string; nextStopId: string }[] {
  try {
    bundledSummaryCache ??= readBundledSummaries();
    return bundledDirectionsCache?.get(stationId) ?? [];
  } catch {
    return [];
  }
}
