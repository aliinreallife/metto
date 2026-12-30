import { it, expect } from "vitest";
import { findRoute } from "./route";
import { alertDelay, describeStop, androidRideUrl } from "./ride-alerts";
import { rideStops } from "./ride-stops";

const name = (id: string) => id;
const departAt = new Date("2026-12-20T07:30:00Z");

it("measures from boarding and preserves connections, walk and wait", () => {
  const route = findRoute("tajrish", "tehran-sadeghiyeh", { departAt })!;
  const stops = rideStops(route, name);
  expect(stops.length).toBeGreaterThan(1);
  expect(stops[0].seconds).toBe(Math.round((route.connections[0].arriveAtMs - departAt.getTime()) / 1000) - route.initialWaitSeconds);
  expect(stops[0].direction).toBeTruthy();
  expect(stops[0].line).toBe(route.segments[1].line);
  expect(stops.at(-1)).toEqual({ station: "tehran-sadeghiyeh", seconds: route.totalSeconds - route.initialWaitSeconds });
  expect(rideStops({ ...route, status: "no_service" }, name)).toEqual([]);
  expect(rideStops({ ...route, connections: [] }, name)).toEqual([]);
});

it("only schedules arrival on direct rides and never warns before boarding", () => {
  const route = findRoute("tajrish", "imam-khomeini", { departAt })!;
  expect(rideStops(route, name)).toEqual([{ station: "imam-khomeini", seconds: route.totalSeconds - route.initialWaitSeconds }]);
  const stops = [95, 650, 700].map(seconds => ({ seconds, station: "A" }));
  expect(stops.map((_, i) => alertDelay(stops, i))).toEqual([0, 530, 651]);
});

it("includes train changes, direction and destination instructions in both languages", () => {
  const change = { station: "A", direction: "B", line: 4, sameLine: true, seconds: 360 };
  expect(describeStop(change, "fa").body).toContain("قطار را عوض کنید");
  expect(describeStop(change, "en").body).toContain("Change trains on Line 4 toward B");
  expect(describeStop({ station: "C", seconds: 480 }, "fa").body).toContain("مقصد شما");
  expect(describeStop(change, "en", true).title).toMatch(/^Test/);
});

it("sends a bounded plan as encoded data to the chosen Android package", () => {
  const plan = { lang: "fa" as const, stops: [{ seconds: 130, station: "تجریش" }], test: true };
  const link = androidRideUrl(plan);
  expect(link).toContain("package=ir.metto.app;end");
  expect(JSON.parse(new URL(link).searchParams.get("plan")!)).toEqual(plan);
  expect(androidRideUrl(plan, true)).toContain("package=ir.metto.app.ridepreview;end");
});
