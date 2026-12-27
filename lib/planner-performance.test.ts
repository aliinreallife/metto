import { describe, expect, it, afterEach } from "vitest";
import { publicPageUrl } from "./performance-url";
import { getAllStations, searchStations, canBoardAtStation, normalize } from "./metro/selectors";
import { __setScheduleDataForTests, findTripDetailed, findTripArrivingByDetailed } from "./schedule-utils";
import type { LineScheduleData } from "./schedule-data";

afterEach(() => __setScheduleDataForTests(null));

describe("planner caches", () => {
  it("preserves prefix priority, substring order and Persian normalization", () => {
    const stations = getAllStations().filter(s => canBoardAtStation(s.id));
    for (const raw of ["", "  ", "teh", "TeHrAn", "ك", "ي", "تجریش", "امام‌", "an", "absent!"]) {
      const q = normalize(raw);
      const ranked = stations.map(station => {
        const names = [normalize(station.name.en), normalize(station.name.fa)];
        const rank = names.some(n => n.startsWith(q)) ? 0 : names.some(n => n.includes(q)) ? 1 : 2;
        return { station, rank };
      }).filter(s => s.rank < 2).sort((a,b) =>
        a.rank - b.rank || a.station.name.en.localeCompare(b.station.name.en));
      for (const limit of [0, 1, 40, 500]) {
        expect(searchStations(raw, limit)).toEqual(ranked.slice(0, limit).map(s => s.station));
      }
    }
  });

  it("reuses segments across lookups without caching the rider's chosen time or train type", () => {
    const day = "friday";
    const rows: LineScheduleData[] = [{
      line: 1, scheduleKey: "1", terminalA: "kahrizak", terminalB: "tajrish", isBranch: false,
      trains: [false, true].map(isExpress => ({
        line: 1, direction: "tajrish", dayType: day, isExpress,
        stops: [
          { stationId: "kahrizak", time: isExpress ? "23:55" : "23:51" },
          { stationId: "tajrish", time: isExpress ? "24:04" : "24:06" },
        ],
      })),
    }];
    __setScheduleDataForTests(rows);
    const forward = (minute: number, localOnly = false) =>
      findTripDetailed("kahrizak", "tajrish", 1, minute, day, { localOnly });
    const reverse = (minute: number) =>
      findTripArrivingByDetailed("kahrizak", "tajrish", 1, minute, day);
    expect(forward(0)).toMatchObject({ trip: { arriveTime: "24:04" } });
    expect(forward(0, true)).toMatchObject({ trip: { arriveTime: "24:06" } });
    expect(forward(1436).status).toBe("no_service");
    expect(reverse(1443).status).toBe("no_service");
    expect(reverse(1446)).toMatchObject({ trip: { departTime: "23:55" } });
    __setScheduleDataForTests([{ ...rows[0], trains: rows[0].trains.slice(0, 1) }]);
    expect(forward(0)).toMatchObject({ trip: { arriveTime: "24:06" } });
    expect(reverse(1444).status).toBe("no_service");
    __setScheduleDataForTests([]);
    expect(forward(0).status).toBe("missing_schedule_data");
  });

  it("keeps shared pins and requested times out of speed measurements", () => {
    expect(publicPageUrl("https://metto.ir/route?op=private&at=11:00#pin")).toBe("https://metto.ir/route");
    expect(publicPageUrl("bad")).toBeNull();
  });
});
