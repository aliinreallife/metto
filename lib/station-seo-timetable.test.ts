import { readFileSync } from "node:fs";
import { getOperationalStationLines } from "./metro/selectors";
import { SEO_STATIONS } from "./station-seo";
import { __setScheduleDataForTests, getAllDepartures } from "./schedule-utils";
import { describe, expect, it } from "vitest";
import { getStationTimetableSummary, getStationTimetableSummarySync } from "./station-seo-timetable";

describe("server-prerendered SEO timetable summaries", () => {
  it("uses bundled scheduled trains rather than guessed station hours", async () => {
    const summary = await getStationTimetableSummary("azadegan");
    expect(summary?.saturday_wednesday).toMatchObject({
      count: 146,
      first: "5:30",
      last: "22:00",
    });
    expect(summary?.thursday).toMatchObject({
      count: 108,
      first: "5:30",
      last: "22:00",
    });
    expect(summary?.friday).toMatchObject({
      count: 98,
      first: "6:00",
      last: "22:00",
    });
  });

  it("does not attribute ambiguous airport or shrine times to downtown Imam Khomeini", () => {
    expect(getStationTimetableSummarySync("emam-khomeini-airport")).toBeNull();
    expect(getStationTimetableSummarySync("holy-shrine-of-imam-khomeini")).toBeNull();
    const downtown = getStationTimetableSummarySync("imam-khomeini")!;
    for (const day of Object.values(downtown)) {
      expect(day.byDestination.map(row => row.line)).toEqual([2, 2]);
    }
  });

  it("does not fabricate a schedule for unknown stations", async () => {
    expect(await getStationTimetableSummary("not-a-station")).toBeNull();
  });
});

it("matches the interactive first and last departure of every Tehran line, destination and service day", () => {
  const data = JSON.parse(readFileSync("public/schedule-data.json", "utf8"));
  __setScheduleDataForTests(data);
  try {
    for (const day of ["saturday_wednesday", "thursday", "friday"] as const) {
      for (const station of SEO_STATIONS) {
        const summary = getStationTimetableSummarySync(station.id)?.[day];
        const departures = getOperationalStationLines(station.id)
          .filter(line => !(station.id === "imam-khomeini" && line === 1))
          .flatMap(line => getAllDepartures(station.id, line, day));
        const label = station.id + "/" + day;
        expect(summary?.count ?? 0, label).toBe(departures.length);
        const groups = Map.groupBy(departures, dep => dep.line + ":" + dep.direction);
        expect(summary?.byDestination.length ?? 0, label).toBe(groups.size);
        for (const times of groups.values()) {
          const { line, direction, time } = times[0];
          expect(summary?.byDestination, label).toContainEqual({
            line, direction, count: times.length, first: time, last: times.at(-1)!.time,
          });
        }
      }
    }
  } finally {
    __setScheduleDataForTests(null);
  }
}, 30_000);
