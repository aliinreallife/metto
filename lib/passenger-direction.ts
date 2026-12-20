// Passenger-facing direction labels, separate from infrastructure and timing.
// Main-service labels are shared by the directory and itinerary. Actual
// short-turn/branch train destinations must not be replaced with a generic name.
import { getRouteStations, canBoardAtStation } from "./metro/selectors";

export const TEHRAN_MAIN_SERVICE_TERMINALS: Readonly<Record<string, readonly [string, string]>> = {
  "4": ["shahid-kolahdooz", "allameh-jafari"],
  "5": ["tehran-sadeghiyeh", "golshahr"],
  "6": ["kouhsar", "shohada-ye-dowlat-abad"],
};

export function passengerDirectionTerminal({
  line, routeId, stations, physicalTerminal, trainTerminal,
}: {
  line: number;
  routeId: string;
  stations: readonly string[];
  physicalTerminal: string;
  trainTerminal?: string;
}): string {
  const route = getRouteStations(routeId);
  const board = route.indexOf(stations[0]);
  const alight = route.indexOf(stations.at(-1) ?? "");
  if (board < 0 || alight < 0 || board === alight) return physicalTerminal;
  const forward = alight > board;
  const isBeyondAlight = (index: number) => forward ? index >= alight : index >= 0 && index <= alight;
  // A selected, scheduled train can have a different real destination.
  // Preserve it when it actually lies beyond the alighting stop and is
  // currently boardable; never advertise an unfinished physical terminal.
  if (trainTerminal && canBoardAtStation(trainTerminal, line) && isBeyondAlight(route.indexOf(trainTerminal))) return trainTerminal;
  const pair = routeId === `line-${line}-main` ? TEHRAN_MAIN_SERVICE_TERMINALS[String(line)] : undefined;
  if (pair) {
    const candidate = pair[forward ? 1 : 0];
    const opposite = route.indexOf(pair[forward ? 0 : 1]);
    const end = route.indexOf(candidate);
    // Do not label an extension ride as terminating before the passenger's
    // destination, nor label a ride starting beyond the main-service section.
    const insideMain = opposite >= 0 && (forward ? board >= opposite : board <= opposite);
    if (insideMain && isBeyondAlight(end) && canBoardAtStation(candidate, line)) return candidate;
  }
  // Other routes and extensions: last boardable stop in travel direction.
  const candidates = forward ? [...route].reverse() : route;
  return candidates.find(id => isBeyondAlight(route.indexOf(id)) && canBoardAtStation(id, line)) ?? physicalTerminal;
}
