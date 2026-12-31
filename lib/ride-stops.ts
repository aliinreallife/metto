import { computeRouteTopology, findRoute, type RouteResult } from "./route";
import { findRecentBoardingTrip, findTripDetailed, type TripResult } from "./schedule-utils";
import { getDayTypeForInstant } from "./holidays/schedule-day";
import type { IsHolidayDate } from "./holidays/types";
import { parseServiceTimeToMinutes, tehranMinuteToInstant, tehranParts } from "./tehran-time";
import { passengerDirectionTerminal } from "./passenger-direction";
import type { RidePlan, StopAlert } from "./ride-alerts";

export function rideStops(route: RouteResult, name: (id: string) => string): StopAlert[] {
  if (route.status !== "complete" || !route.segments.length || route.connections.length !== route.segments.length - 1) return [];
  const start = route.departedAtMs + route.initialWaitSeconds * 1000;
  const result: StopAlert[] = [];
  for (const [i, change] of route.connections.entries()) {
    const next = route.segments[i + 1];
    result.push({
      seconds: Math.round((change.arriveAtMs - start) / 1000),
      station: name(change.stationId),
      line: next.line,
      sameLine: change.type === "train_change",
      direction: name(passengerDirectionTerminal({
        line: next.line, routeId: next.routeId, stations: next.stations,
        physicalTerminal: next.terminal, trainTerminal: route.trips[i + 1]?.train.stops.at(-1)?.stationId,
      })),
    });
  }
  result.push({ seconds: route.totalSeconds - route.initialWaitSeconds, station: name(route.path[route.path.length - 1]) });
  return result.every((r, i) => Number.isFinite(r.seconds) && r.seconds > (result[i - 1]?.seconds ?? 0)) ? result : [];
}

export const BOARDING_GRACE_SECONDS = 120;

// Keep the already boarded departure fixed while the confirmation is open.
// Never replay an alert for a stop the timetable says has already passed.
export function remainingRideStops(stops: StopAlert[], elapsedSeconds: number): StopAlert[] {
  return stops.map(stop => ({ ...stop, seconds: stop.seconds - Math.max(0, Math.ceil(elapsedSeconds)) }))
    .filter(stop => stop.seconds > 0);
}

/** The confirmation result is the single gate for hand-off and measurement.
 * Null is cancellation or expiry, never an analytics event. Demo timing
 * remains relative to its confirmation and does not count as boarding. */
export function confirmRidePlan(choice: RidePlan | null, elapsedSeconds: number): { plan: RidePlan; countBoarded: boolean } | null {
  if (!choice) return null;
  const remaining = choice.test ? choice.stops : remainingRideStops(choice.stops, elapsedSeconds);
  if (!remaining.length) return null;
  const plan = { ...choice, stops: remaining };
  return { plan, countBoarded: !plan.test };
}

function serviceClock(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Resolve boarding separately from future journey planning. All lookups are local. */
export function tehranBoardingStops(
  from: string, to: string, atMs: number, name: (id: string) => string,
  isHolidayDate?: IsHolidayDate, recentOnly = false,
): StopAlert[] {
  const first = computeRouteTopology(from, to)?.segments[0];
  if (!first) return [];
  const earliest = atMs - BOARDING_GRACE_SECONDS * 1000;
  const today = getDayTypeForInstant(atMs, isHolidayDate);
  const todayStart = tehranMinuteToInstant(today.tehranDateStr, 0);
  // Include yesterday's >=24:00 service rows. They can still be running
  // after midnight and must use yesterday's holiday/day-type.
  let best: { trip: TripResult; departureMs: number; serviceStart: number } | undefined;
  for (const day of [today, getDayTypeForInstant(todayStart - 1, isHolidayDate)]) {
    const serviceStart = tehranMinuteToInstant(day.tehranDateStr, 0);
    const trip = findRecentBoardingTrip(first.stations[0], first.stations.at(-1)!, first.line,
      Math.ceil((earliest - serviceStart) / 60_000), Math.floor((atMs - serviceStart) / 60_000), day.dayType);
    if (!trip) continue;
    const departureMs = serviceStart + parseServiceTimeToMinutes(trip.departTime) * 60_000;
    if (!best || departureMs > best.departureMs) best = { trip, departureMs, serviceStart };
  }
  if (!best) {
    if (recentOnly) return [];
    // If the rider boards a delayed/early train outside the published window,
    // use the fresh journey's relative travel estimate, not its platform wait.
    // A known no-service journey must never synthesize alerts.
    const fresh = findRoute(from, to, { departAt: new Date(atMs), isHolidayDate });
    return fresh ? rideStops(fresh, name) : [];
  }
  const { departureMs, trip, serviceStart } = best;
  const actualDay = getDayTypeForInstant(departureMs, isHolidayDate);
  const actualStart = tehranMinuteToInstant(actualDay.tehranDateStr, 0);
  const departureMinute = (departureMs - actualStart) / 60_000;
  const normalized = actualStart === serviceStart ? trip : {
    ...trip,
    departTime: serviceClock(departureMinute),
    arriveTime: serviceClock(departureMinute + trip.travelMinutes),
  };
  let firstLookup = true;
  const boarded = findRoute(from, to, {
    departAt: new Date(departureMs), isHolidayDate,
    tripLookup(args) {
      if (firstLookup) {
        firstLookup = false;
        return { status: "found", trip: normalized };
      }
      return findTripDetailed(args.fromId, args.toId, args.line, args.afterMinutes, args.dayType);
    },
  });
  return boarded ? remainingRideStops(rideStops(boarded, name), (atMs - departureMs) / 1000) : [];
}

/** Published direct city timetable adapter: use the latest already departed
 * row within the grace window, otherwise the current forward estimate. */
export function publishedBoardingStops(
  tripsAt: (instantMs: number) => readonly { departureMs: number; minutes: number }[],
  atMs: number, station: string, recentOnly = false,
): StopAlert[] {
  const earliest = atMs - BOARDING_GRACE_SECONDS * 1000;
  const todayStart = tehranMinuteToInstant(tehranParts(atMs).dateStr, 0);
  const candidates = earliest < todayStart ? [...tripsAt(earliest), ...tripsAt(todayStart)] : tripsAt(earliest);
  const recent = candidates.filter(trip => trip.departureMs >= earliest && trip.departureMs <= atMs)
    .reduce<{ departureMs: number; minutes: number } | undefined>((best, trip) =>
      !best || trip.departureMs > best.departureMs ? trip : best, undefined);
  if (recent) return remainingRideStops([{ station, seconds: recent.minutes * 60 }], (atMs - recent.departureMs) / 1000);
  if (recentOnly) return [];
  const next = tripsAt(atMs)[0];
  return next && next.minutes > 0 ? [{ station, seconds: next.minutes * 60 }] : [];
}
