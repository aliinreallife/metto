import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { canBoardAtStation, getStation, getOperationalStationLines } from "./metro/selectors";
import { STATIONS } from "./metro/stations";
import { __setScheduleDataForTests, getAllDepartures, getNextDepartures, hasStationTimetable, remapScheduleIds, type Departure } from "./schedule-utils";
import type { DayType, LineScheduleData } from "./schedule-data";

const days: DayType[] = ["saturday_wednesday", "thursday", "friday"];
// Reference selector mirrors the previous full scan, independent of the index.
function reference(data: LineScheduleData[], station: string, line: number, day: DayType): Departure[] {
  if (!canBoardAtStation(station, line)) return [];
  return data.filter(group => group.line === line).flatMap(group => group.trains.flatMap(train => {
    if (train.dayType !== day) return [];
    const stop = train.stops.find(s => s.stationId === station);
    const direction = train.stops.at(-1)?.stationId;
    if (!stop || !direction || direction === station) return [];
    const [hour, minute] = stop.time.split(":").map(Number);
    return [{
      time: stop.time, direction, directionName: getStation(direction)?.name.fa ?? direction,
      line: train.line, isExpress: train.isExpress, minutesUntil: hour * 60 + minute,
    }];
  })).sort((a, b) => a.minutesUntil - b.minutesUntil);
}
afterEach(() => __setScheduleDataForTests(null));

describe("indexed station departures", () => {
  it("matches the old full-scan results for every boardable Tehran station and service day", () => {
    const raw = JSON.parse(readFileSync("public/schedule-data.json", "utf8")) as LineScheduleData[];
    const data = remapScheduleIds(raw);
    __setScheduleDataForTests(raw);
    const cases = STATIONS.flatMap(station => getOperationalStationLines(station.id).map(line => ({ station: station.id, line })));
    const before = performance.now();
    const expected = cases.map(({ station, line }) => days.map(day => reference(data, station, line, day)));
    const referenceMs = performance.now() - before;
    const started = performance.now();
    // Iterate by day to mimic the directory and avoid churning the bounded LRU.
    const indexed = days.map(day => cases.map(({ station, line }) => getAllDepartures(station, line, day)));
    const indexMs = performance.now() - started;
    console.info(`[station performance] ${cases.length} station/line pairs × 3 service days; reference ${referenceMs.toFixed(1)}ms, indexed ${indexMs.toFixed(1)}ms (cold indexes, same dataset; timing not an assertion)`);
    for (const [i, { station, line }] of cases.entries()) {
      expect(hasStationTimetable(station, line)).toBe(expected[i].some(rows => rows.length > 0));
      for (const [j, day] of days.entries()) {
        expect(indexed[j][i]).toEqual(expected[i][j]);
        const next = expected[i][j].filter(row => row.minutesUntil >= 600).slice(0, 3).map(row => ({ ...row, minutesUntil: row.minutesUntil - 600 }));
        expect(getNextDepartures(station, line, day, 3, new Date("2026-09-07T10:00:00+03:30"))).toEqual(next);
      }
    }
    __setScheduleDataForTests([]);
    expect(getAllDepartures("tajrish", 1, "saturday_wednesday")).toEqual([]);
    expect(hasStationTimetable("tajrish", 1)).toBe(false);
  }, 60_000);
});
