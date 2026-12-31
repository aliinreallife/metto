import { afterEach, describe, expect, it } from "vitest";
import { __setScheduleDataForTests, findRecentBoardingTrip } from "./schedule-utils";
import type { LineScheduleData } from "./schedule-data";
import { tehranBoardingStops, publishedBoardingStops, remainingRideStops, confirmRidePlan } from "./ride-stops";
import { tehranMinuteToInstant } from "./tehran-time";
import { computeRouteTopology, findRoute } from "./route";

const day = "2026-12-20";
const at = (minute: number, seconds = 0) => tehranMinuteToInstant(day, minute) + seconds * 1000;
const name = (id: string) => id;
function rows(trips: [string, string, boolean?][], dayType: "saturday_wednesday" | "friday" = "saturday_wednesday"): LineScheduleData[] {
  return [{ line: 1, scheduleKey: "1", terminalA: "tajrish", terminalB: "kahrizak", isBranch: false, trains: trips.map(([from, to, isExpress]) => ({
    line: 1, direction: "kahrizak", dayType, isExpress: !!isExpress,
    stops: [{ stationId: "tajrish", time: from }, { stationId: "imam-khomeini", time: to }],
  })) }];
}
afterEach(() => __setScheduleDataForTests(null));

describe("boarding grace", () => {
  it("chooses the latest compatible departure instead of the earliest arrival or a future train", () => {
    __setScheduleDataForTests(rows([["10:00","10:25"], ["10:01","10:13",true], ["10:03","10:12",true]]));
    expect(findRecentBoardingTrip("tajrish","imam-khomeini",1,600,602,"saturday_wednesday")?.departTime).toBe("10:01");
    expect(tehranBoardingStops("tajrish","imam-khomeini",at(602),name)).toEqual([{station:"imam-khomeini",seconds:660}]);
  });
  it("includes the last departure at exactly two minutes, never extends the grace", () => {
    __setScheduleDataForTests(rows([["10:00","10:25"]]));
    expect(tehranBoardingStops("tajrish","imam-khomeini",at(602),name,undefined,true)).toEqual([{station:"imam-khomeini",seconds:1380}]);
    expect(tehranBoardingStops("tajrish","imam-khomeini",at(602,1),name)).toEqual([]);
  });
  it("recalculates a 30-minute-old search from new boarding time", () => {
    __setScheduleDataForTests(rows([["10:00","10:25"], ["10:29","10:42",true], ["10:35","10:50"]]));
    expect(tehranBoardingStops("tajrish","imam-khomeini",at(630),name)).toEqual([{station:"imam-khomeini",seconds:720}]);
  });
  it("does not invent a train when timetable has no matching service", () => {
    __setScheduleDataForTests(rows([["10:00","10:25"]]));
    expect(tehranBoardingStops("tajrish","imam-khomeini",at(640),name)).toEqual([]);
  });
  it("uses new schedule duration without adding future wait outside grace", () => {
    __setScheduleDataForTests(rows([["10:00","10:25"], ["10:15","10:30"]]));
    expect(tehranBoardingStops("tajrish","imam-khomeini",at(610),name)).toEqual([{station:"imam-khomeini",seconds:900}]);
    expect(tehranBoardingStops("tajrish","imam-khomeini",at(610),name,undefined,true)).toEqual([]);
  });
  it("handles previous service-day 24+ trains", () => {
    __setScheduleDataForTests(rows([["24:01","24:20"]]));
    expect(tehranBoardingStops("tajrish","imam-khomeini",at(1442),name,undefined,true)).toEqual([{station:"imam-khomeini",seconds:1080}]);
  });
  it("propagates connecting train timing from the boarded train, not the next departure", () => {
    const topology = computeRouteTopology("tajrish", "tehran-sadeghiyeh")!;
    expect(topology.segments.length).toBe(2);
    const data: LineScheduleData[] = topology.segments.map((segment, i) => ({
      line: segment.line, scheduleKey: String(segment.line),
      terminalA: segment.stations[0], terminalB: segment.stations.at(-1)!, isBranch: false,
      trains: (i === 0 ? [["10:00", "10:10"], ["10:06", "10:16"]] : [["10:17", "10:30"], ["10:35", "10:48"]]).map(([departure, arrival]) => ({
        line: segment.line, direction: segment.terminal, dayType: "saturday_wednesday", isExpress: false,
        stops: [{ stationId: segment.stations[0], time: departure }, { stationId: segment.stations.at(-1)!, time: arrival }],
      })),
    }));
    __setScheduleDataForTests(data);
    const actual = findRoute("tajrish", "tehran-sadeghiyeh", { departAt: new Date(at(600)) })!;
    expect(actual.status).toBe("complete");
    const result = tehranBoardingStops("tajrish", "tehran-sadeghiyeh", at(601), name);
    expect(result[0]).toMatchObject({ seconds: 540, line: topology.segments[1].line });
    expect(result.at(-1)?.seconds).toBe(actual.totalSeconds - 60);
  });
  it("never replays elapsed stops or postpones a later transfer during confirmation", () => {
    expect(remainingRideStops([{ station:"A",seconds:15 },{ station:"B",seconds:400 }],20)).toEqual([{ station:"B",seconds:380 }]);
  });
  it("uses latest city trip in grace even when no future train exists", () => {
    const source = [{ departureMs: at(600), minutes: 25 },{ departureMs: at(601), minutes: 20 }];
    const tripsAt = (instant: number) => source.filter(x => x.departureMs >= instant);
    expect(publishedBoardingStops(tripsAt,at(602), "B",true)).toEqual([{ station:"B",seconds:1140 }]);
    expect(publishedBoardingStops(tripsAt,at(604), "B")).toEqual([]);
  });
});

describe("boarding confirmation analytics eligibility", () => {
  const ride = { lang: "en" as const, stops: [{ station: "A", seconds: 15 }, { station: "B", seconds: 400 }] };
  it("keeps remaining ride time and counts only valid real confirmations", () => {
    expect(confirmRidePlan(ride, 20)).toEqual({
      plan: { lang: "en", stops: [{ station: "B", seconds: 380 }] },
      countBoarded: true,
    });
  });
  it("does not count expired, cancelled or demo confirmations", () => {
    expect(confirmRidePlan(ride, 400)).toBeNull();
    expect(confirmRidePlan(null, 0)).toBeNull();
    expect(confirmRidePlan({ ...ride, test: true }, 1000)).toEqual({
      plan: { ...ride, test: true }, countBoarded: false,
    });
  });
});
