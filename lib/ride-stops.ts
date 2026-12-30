import type { RouteResult } from "./route";
import { passengerDirectionTerminal } from "./passenger-direction";
import type { StopAlert } from "./ride-alerts";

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
