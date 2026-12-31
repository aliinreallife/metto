// Dependency-free, network-free replay of the real timetable/boarding modules.
// Node 24 only: resolve repo-style extensionless TS and JSON imports for this process.
// No dependencies are installed and no production code is stubbed.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, test } from "node:test";

const root = new URL("../", import.meta.url);
registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith(root.href) && url.endsWith(".json")) return nextLoad(url, { ...context, importAttributes: { type: "json" } });
    return nextLoad(url, context);
  },
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(root.href) && (specifier.startsWith(".") || specifier.startsWith("@/"))) {
      const url = specifier.startsWith("@/") ? new URL(specifier.slice(2), root) : new URL(specifier, context.parentURL);
      if (url.pathname.endsWith(".json")) {
        return nextResolve(url.href, { ...context, importAttributes: { type: "json" } });
      }
      if (!existsSync(fileURLToPath(url))) {
        for (const suffix of [".ts", "/index.ts", ".js"]) {
          const candidate = new URL(url.href + suffix);
          if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  }
});

const { __setScheduleDataForTests, findRecentBoardingTrip } = await import("../lib/schedule-utils.ts");
const { tehranBoardingStops, publishedBoardingStops, remainingRideStops, confirmRidePlan } = await import("../lib/ride-stops.ts");
const { tehranMinuteToInstant } = await import("../lib/tehran-time.ts");
const { computeRouteTopology, findRoute } = await import("../lib/route.ts");
const day = "2026-12-20";
const at = (minute, seconds = 0) => tehranMinuteToInstant(day, minute) + seconds * 1000;
const name = id => id;
const rows = trips => [{ line: 1, scheduleKey: "1", terminalA: "tajrish", terminalB: "kahrizak", isBranch: false,
  trains: trips.map(([from, to, isExpress]) => ({ line: 1, direction: "kahrizak", dayType: "saturday_wednesday",
    isExpress: !!isExpress, stops: [{ stationId: "tajrish", time: from }, { stationId: "imam-khomeini", time: to }] })) }];
afterEach(() => __setScheduleDataForTests(null));

test("late search takes latest departed compatible train, not future express", () => {
  __setScheduleDataForTests(rows([["10:00","10:25"],["10:01","10:13",true],["10:03","10:12",true]]));
  assert.equal(findRecentBoardingTrip("tajrish","imam-khomeini",1,600,602,"saturday_wednesday")?.departTime,"10:01");
  assert.deepEqual(tehranBoardingStops("tajrish","imam-khomeini",at(602),name),[{station:"imam-khomeini",seconds:660}]);
});
test("last train inclusive 120s, expired grace never fabricates service", () => {
  __setScheduleDataForTests(rows([["10:00","10:25"]]));
  assert.deepEqual(tehranBoardingStops("tajrish","imam-khomeini",at(602),name,undefined,true),[{station:"imam-khomeini",seconds:1380}]);
  assert.deepEqual(tehranBoardingStops("tajrish","imam-khomeini",at(602,1),name),[]);
  assert.deepEqual(tehranBoardingStops("tajrish","imam-khomeini",at(640),name),[]);
});
test("30-minute old search resolves at actual boarding time", () => {
  __setScheduleDataForTests(rows([["10:00","10:25"],["10:29","10:42",true],["10:35","10:50"]]));
  assert.deepEqual(tehranBoardingStops("tajrish","imam-khomeini",at(630),name),[{station:"imam-khomeini",seconds:720}]);
});
test("outside grace uses relative duration only; no added platform wait", () => {
  __setScheduleDataForTests(rows([["10:00","10:25"],["10:15","10:30"]]));
  assert.deepEqual(tehranBoardingStops("tajrish","imam-khomeini",at(610),name),[{station:"imam-khomeini",seconds:900}]);
  assert.deepEqual(tehranBoardingStops("tajrish","imam-khomeini",at(610),name,undefined,true),[]);
});
test("previous service-day 24+ train remains valid", () => {
  __setScheduleDataForTests(rows([["24:01","24:20"]]));
  assert.deepEqual(tehranBoardingStops("tajrish","imam-khomeini",at(1442),name,undefined,true),[{station:"imam-khomeini",seconds:1080}]);
});
test("transfer still uses timing of train boarded rather than next departure", () => {
  const topology=computeRouteTopology("tajrish","tehran-sadeghiyeh");
  assert.equal(topology.segments.length,2);
  __setScheduleDataForTests(topology.segments.map((segment,i)=>({
    line:segment.line,scheduleKey:String(segment.line),terminalA:segment.stations[0],terminalB:segment.stations.at(-1),isBranch:false,
    trains:(i===0?[["10:00","10:10"],["10:06","10:16"]]:[["10:17","10:30"],["10:35","10:48"]]).map(([departure,arrival])=>({
      line:segment.line,direction:segment.terminal,dayType:"saturday_wednesday",isExpress:false,
      stops:[{stationId:segment.stations[0],time:departure},{stationId:segment.stations.at(-1),time:arrival}]
    }))
  })));
  const actual=findRoute("tajrish","tehran-sadeghiyeh",{departAt:new Date(at(600))});
  assert.equal(actual.status,"complete");
  const result=tehranBoardingStops("tajrish","tehran-sadeghiyeh",at(601),name);
  assert.equal(result[0].seconds,540);
  assert.equal(result[0].line,topology.segments[1].line);
  assert.equal(result.at(-1).seconds,actual.totalSeconds-60);
});
test("confirmation drops elapsed transfer/arrival rather than resetting timetable", () => {
  const stops=[{station:"A",seconds:15},{station:"B",seconds:400}];
  assert.deepEqual(remainingRideStops(stops,20),[{station:"B",seconds:380}]);
  assert.deepEqual(remainingRideStops(stops,400),[]);
  assert.deepEqual(remainingRideStops(stops,400.01),[]);
  assert.deepEqual(stops,[{station:"A",seconds:15},{station:"B",seconds:400}]);
});
test("published-city adapter keeps last departed train and expires it", () => {
  const source=[{departureMs:at(600),minutes:25},{departureMs:at(601),minutes:20}];
  const tripsAt=instant=>source.filter(x=>x.departureMs>=instant);
  assert.deepEqual(publishedBoardingStops(tripsAt,at(602),"B",true),[{station:"B",seconds:1140}]);
  assert.deepEqual(publishedBoardingStops(tripsAt,at(604),"B"),[]);
});

test("actual confirmation gate: valid real ride keeps remaining time", () => {
  const ride={lang:"en",stops:[{station:"A",seconds:15},{station:"B",seconds:400}]};
  assert.deepEqual(confirmRidePlan(ride,20),{plan:{lang:"en",stops:[{station:"B",seconds:380}]},countBoarded:true});
  assert.deepEqual(ride.stops,[{station:"A",seconds:15},{station:"B",seconds:400}]);
});
test("actual confirmation gate: cancelled, empty, expired and demo do not count", () => {
  const ride={lang:"en",stops:[{station:"A",seconds:15},{station:"B",seconds:400}]};
  assert.equal(confirmRidePlan(null,0),null);
  assert.equal(confirmRidePlan(ride,400),null);
  assert.equal(confirmRidePlan({lang:"en",stops:[]},0),null);
  assert.deepEqual(confirmRidePlan({...ride,test:true},1000),{plan:{...ride,test:true},countBoarded:false});
});
