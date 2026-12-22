// Client-safe multi-city domain facade shared by REST API, remote MCP, stdio MCP,
// and browser WebMCP executors.
//
// Zero node: imports and zero MCP SDK imports so it bundles cleanly in both
// browser and server environments. Tehran keeps its existing stable station
// slugs (e.g. "tajrish") and planner intact; regional cities use their
// canonical namespaced station IDs (e.g. "isfahan:station:qods") while also
// accepting short slugs ("qods") or station names when `city` is specified.

import bundledHolidaysRaw from "../../public/holidays.json";
import { CITIES, getCityMeta, type CityId } from "../cities";
import {
  CITY_EDGES,
  CITY_LINES,
  CITY_STATIONS,
  normalizeCitySearch,
  type CityStation,
} from "../city-catalog";
import { getUntimedCityPlanner } from "../city-previews";
import { haversineKm, type AmenityKey } from "../geo";
import {
  parseHolidayDataset,
  type HolidayDataset,
} from "../holidays/local-dataset";
import type { IsHolidayDate } from "../holidays/types";
import { findIsfahanTrips, isfahanServiceData } from "../isfahan-timetable";
import { STATION_ALIASES } from "../metro/aliases";
import { LINES } from "../metro/lines";
import {
  canBoardAtStation,
  getAllStations,
  getStation,
  getStationLines,
  getStationNeighbors,
  resolveStationId,
} from "../metro/selectors";
import { findTabrizTrips, tabrizServiceData } from "../tabriz-timetable";
import { tehranParts } from "../tehran-time";
import {
  CONFLICTING_TIMES_ERROR,
  CROSS_CITY_ROUTE_ERROR,
  INVALID_ARRIVE_BY_ERROR,
  INVALID_DEPART_AT_ERROR,
  MASHHAD_TIMING_UNAVAILABLE_ERROR,
  SUPPORTED_CITY_IDS,
  parseDepartAtParam,
  type RouteLeg,
} from "./tool-defs";

export type CityFilter = CityId | "all";

export type UnifiedStation = {
  /** Tehran uses bare slugs ("tajrish"); regional cities use "<city>:station:<slug>". */
  id: string;
  city: CityId;
  name: string;
  fa: string;
  lines: number[];
  lat: number;
  lng: number;
  status: string;
  amenities: Record<string, boolean | null | undefined>;
};

export type UnifiedNeighbor = {
  stationId: string;
  lineId: number;
  routeId?: string;
  branchId?: string;
  status: string;
};

export type UnifiedNearbyResult = {
  station: UnifiedStation;
  km: number;
};

export type RegionalRouteSegment = {
  line: number;
  routeId: string;
  stations: string[];
  terminal: string;
  changeFromPrevious: { type: "none" } | { type: "line_transfer" };
};

export type RegionalRouteResult = {
  city: Exclude<CityId, "tehran">;
  origin: UnifiedStation;
  destination: UnifiedStation;
  timeMode: "now" | "depart" | "arrive" | "none";
  status: "complete" | "no_service" | "path_only";
  timing: "timetable" | "unavailable";
  stops: number;
  transfers: number;
  travelTimeMinutes: number | null;
  departedAt: string | null;
  estimatedArrival: string | null;
  breakdownSeconds: {
    initialWait: number;
    ride: number;
    transferWalk: number;
    transferWait: number;
    trainChangeWait: number;
    total: number;
  } | null;
  path: string[];
  hops: { from: string; to: string; line: number }[];
  segments: RegionalRouteSegment[];
  legs: RouteLeg[];
  legTiming: ("timetable" | "no-service" | "unavailable")[];
  scheduleNote: string;
};

export type RegionalRouteOutcome =
  | { ok: true; route: RegionalRouteResult }
  | { ok: false; status: 400 | 404; error: string };

const BUNDLED_HOLIDAY_DATASET: HolidayDataset | null =
  parseHolidayDataset(bundledHolidaysRaw);

export function getBundledHolidayDataset(): HolidayDataset | null {
  return BUNDLED_HOLIDAY_DATASET;
}

function parseLineNumber(lineId: string): number {
  const n = Number(lineId.split(":").at(-1));
  return Number.isFinite(n) ? n : 0;
}

function publicStationId(station: CityStation): string {
  return station.cityId === "tehran" ? station.localId : station.id;
}

function toUnifiedStation(station: CityStation): UnifiedStation {
  return {
    id: publicStationId(station),
    city: station.cityId,
    name: station.names.en,
    fa: station.names.fa,
    lines: station.lineIds.map(parseLineNumber).filter((n) => n > 0),
    lat: station.location.lat,
    lng: station.location.lng,
    status: station.status,
    amenities: { ...(station.reportedAmenities ?? station.amenities) },
  };
}

export function inferCityFromStationId(rawId: string): CityId | null {
  const trimmed = rawId.trim();
  const match = /^([a-z]+):station:/.exec(trimmed);
  if (!match) return null;
  const candidate = match[1];
  return (SUPPORTED_CITY_IDS as readonly string[]).includes(candidate)
    ? (candidate as CityId)
    : null;
}

export function parseCityParam(
  raw: unknown,
  enabledCities: readonly CityId[],
  options: { allowAll?: boolean } = {},
): { ok: true; city: CityFilter | undefined } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, city: undefined };
  }
  if (typeof raw !== "string") {
    return {
      ok: false,
      error: `Invalid 'city' (expected one of: ${enabledCities.join(", ")}${options.allowAll ? ", all" : ""}).`,
    };
  }
  const normalized = raw.trim().toLowerCase();
  if (options.allowAll && normalized === "all") {
    return { ok: true, city: "all" };
  }
  if ((enabledCities as readonly string[]).includes(normalized)) {
    return { ok: true, city: normalized as CityId };
  }
  return {
    ok: false,
    error: `Unknown or unavailable city '${raw}'. Supported cities: ${enabledCities.join(", ")}${options.allowAll ? ", all" : ""}.`,
  };
}

export function resolveCityForStation(args: {
  explicitCity?: CityId;
  id: string;
  defaultCity?: CityId;
  enabledCities: readonly CityId[];
}): { ok: true; city: CityId } | { ok: false; error: string } {
  const inferred = inferCityFromStationId(args.id);
  if (inferred && !(args.enabledCities as readonly string[]).includes(inferred)) {
    return {
      ok: false,
      error: `City '${inferred}' is not currently enabled.`,
    };
  }
  if (args.explicitCity && inferred && args.explicitCity !== inferred) {
    return {
      ok: false,
      error: `Station '${args.id}' belongs to '${inferred}', not '${args.explicitCity}'.`,
    };
  }
  const city = args.explicitCity ?? inferred ?? args.defaultCity ?? "tehran";
  if (!(args.enabledCities as readonly string[]).includes(city)) {
    return {
      ok: false,
      error: `City '${city}' is not currently enabled.`,
    };
  }
  return { ok: true, city };
}

export function resolveCityForRoute(args: {
  explicitCity?: CityId;
  from: string;
  to: string;
  defaultCity?: CityId;
  enabledCities: readonly CityId[];
}): { ok: true; city: CityId } | { ok: false; error: string } {
  const fromCity = inferCityFromStationId(args.from);
  const toCity = inferCityFromStationId(args.to);
  if (fromCity && toCity && fromCity !== toCity) {
    return { ok: false, error: CROSS_CITY_ROUTE_ERROR };
  }
  const inferred = fromCity ?? toCity;
  if (args.explicitCity && inferred && args.explicitCity !== inferred) {
    return { ok: false, error: CROSS_CITY_ROUTE_ERROR };
  }
  const city = args.explicitCity ?? inferred ?? args.defaultCity ?? "tehran";
  // Catch unprefixed Tehran slugs/names mixed with a regional city ID
  // (e.g. from=tajrish&to=mashhad:station:airport).
  if (city !== "tehran") {
    const fromUnprefixed = !fromCity && !findCityStation(city, args.from) && !!findCityStation("tehran", args.from);
    const toUnprefixed = !toCity && !findCityStation(city, args.to) && !!findCityStation("tehran", args.to);
    if (fromUnprefixed || toUnprefixed) {
      return { ok: false, error: CROSS_CITY_ROUTE_ERROR };
    }
  }
  if (!(args.enabledCities as readonly string[]).includes(city)) {
    return {
      ok: false,
      error: `City '${city}' is not currently enabled.`,
    };
  }
  return { ok: true, city };
}

export function getCitySummaries(enabledCities: readonly CityId[]) {
  return CITIES.filter((c) => enabledCities.includes(c.slug)).map((meta) => {
    const stations = CITY_STATIONS.filter((s) => s.cityId === meta.slug);
    const lines = CITY_LINES.filter((l) => l.cityId === meta.slug).map((l) => ({
      line: parseLineNumber(l.id),
      id: l.id,
      color: l.color,
    }));
    return {
      slug: meta.slug,
      name: meta.name,
      timing: meta.timing,
      stationCount: stations.length,
      lineCount: lines.length,
      lines,
      bounds: meta.bounds,
    };
  });
}

export function listCityStations(args: {
  city: CityFilter;
  line?: number;
  search?: string;
  enabledCities: readonly CityId[];
}): { city: CityFilter; lines: number[]; stations: UnifiedStation[] } {
  const scopeCities =
    args.city === "all"
      ? [...args.enabledCities]
      : args.enabledCities.includes(args.city)
        ? [args.city]
        : [];

  let list = CITY_STATIONS.filter((s) => scopeCities.includes(s.cityId)).map(
    toUnifiedStation,
  );

  if (args.line !== undefined) {
    list = list.filter((s) => s.lines.includes(args.line!));
  }
  if (args.search && args.search.trim().length > 0) {
    const q = normalizeCitySearch(args.search);
    list = list.filter(
      (s) =>
        normalizeCitySearch(s.name).includes(q) ||
        normalizeCitySearch(s.fa).includes(q) ||
        normalizeCitySearch(s.id).includes(q),
    );
  }

  const lines = Array.from(
    new Set(
      CITY_LINES.filter((l) => scopeCities.includes(l.cityId))
        .map((l) => parseLineNumber(l.id))
        .filter((n) => n > 0),
    ),
  ).sort((a, b) => a - b);

  return { city: args.city, lines, stations: list };
}

export function getCityLines(
  city: CityFilter,
  enabledCities: readonly CityId[],
) {
  const scopeCities =
    city === "all"
      ? [...enabledCities]
      : enabledCities.includes(city)
        ? [city]
        : [];
  const allStations = CITY_STATIONS.filter((s) => scopeCities.includes(s.cityId));
  return CITY_LINES.filter((l) => scopeCities.includes(l.cityId)).map((l) => {
    const lineNum = parseLineNumber(l.id);
    const matching = allStations.filter((s) => s.lineIds.includes(l.id));
    return {
      city: l.cityId,
      line: lineNum,
      id: l.id,
      color: l.color,
      stationCount: matching.length,
      stations: matching.map(publicStationId),
    };
  });
}

export function listAvailableStationIds(city: CityId, limit = 30): string[] {
  if (city === "tehran") {
    return getAllStations()
      .slice(0, limit)
      .map((s) => s.id);
  }
  return CITY_STATIONS.filter((s) => s.cityId === city)
    .slice(0, limit)
    .map((s) => s.id);
}

export function findCityStation(
  city: CityId,
  rawId: string,
): UnifiedStation | null {
  const trimmed = rawId.trim();
  if (!trimmed) return null;

  if (city === "tehran") {
    const stripped = trimmed.startsWith("tehran:station:")
      ? trimmed.slice("tehran:station:".length)
      : trimmed;
    const slug = resolveStationId(stripped);
    if (slug) {
      const s = getStation(slug);
      if (s) {
        return {
          id: s.id,
          city: "tehran",
          name: s.name.en,
          fa: s.name.fa,
          lines: getStationLines(s.id),
          lat: s.location.lat,
          lng: s.location.lng,
          status: s.status,
          amenities: { ...s.amenities },
        };
      }
    }
    const q = normalizeCitySearch(stripped);
    const byName = getAllStations().find(
      (s) =>
        normalizeCitySearch(s.name.en) === q ||
        normalizeCitySearch(s.name.fa) === q,
    );
    if (!byName) return null;
    return {
      id: byName.id,
      city: "tehran",
      name: byName.name.en,
      fa: byName.name.fa,
      lines: getStationLines(byName.id),
      lat: byName.location.lat,
      lng: byName.location.lng,
      status: byName.status,
      amenities: { ...byName.amenities },
    };
  }

  const cityStations = CITY_STATIONS.filter((s) => s.cityId === city);
  const fullId = trimmed.startsWith(`${city}:station:`)
    ? trimmed
    : `${city}:station:${trimmed}`;
  const exact = cityStations.find((s) => s.id === fullId || s.id === trimmed);
  if (exact) return toUnifiedStation(exact);

  const q = normalizeCitySearch(trimmed);
  const byName = cityStations.find(
    (s) =>
      normalizeCitySearch(s.names.en) === q ||
      normalizeCitySearch(s.names.fa) === q ||
      normalizeCitySearch(s.id.slice(`${city}:station:`.length)) === q,
  );
  return byName ? toUnifiedStation(byName) : null;
}

export function getLegacyStationIds(city: CityId, stationId: string): string[] {
  if (city !== "tehran") return [];
  return Object.entries(STATION_ALIASES)
    .filter(([, v]) => v === stationId)
    .map(([k]) => k);
}

export function getCityStationNeighbors(
  city: CityId,
  stationId: string,
): UnifiedNeighbor[] {
  if (city === "tehran") {
    return getStationNeighbors(stationId);
  }
  const seen = new Set<string>();
  const out: UnifiedNeighbor[] = [];
  for (const edge of CITY_EDGES) {
    if (!edge.lineId.startsWith(`${city}:line:`)) continue;
    let other: string | null = null;
    if (edge.from === stationId) other = edge.to;
    else if (edge.to === stationId) other = edge.from;
    if (!other) continue;
    const lineId = parseLineNumber(edge.lineId);
    const key = `${other}|${lineId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ stationId: other, lineId, status: edge.status });
  }
  return out.sort(
    (a, b) => a.lineId - b.lineId || a.stationId.localeCompare(b.stationId),
  );
}

export function findNearbyCityStations(args: {
  lat: number;
  lng: number;
  city: CityFilter;
  limit: number;
  amenities?: AmenityKey[];
  enabledCities: readonly CityId[];
}): UnifiedNearbyResult[] {
  const scopeCities =
    args.city === "all"
      ? [...args.enabledCities]
      : args.enabledCities.includes(args.city)
        ? [args.city]
        : [];
  const required = args.amenities ?? [];

  return CITY_STATIONS.filter((s) => {
    if (!scopeCities.includes(s.cityId)) return false;
    const boardable =
      s.cityId === "tehran"
        ? canBoardAtStation(s.localId)
        : s.status === "operational" && s.operationalLineIds.length > 0;
    if (!boardable) return false;
    if (required.length === 0) return true;
    const amenities = s.reportedAmenities ?? s.amenities;
    return required.every((k) => amenities[k] === true);
  })
    .map((s) => ({
      station: toUnifiedStation(s),
      km: haversineKm(args.lat, args.lng, s.location.lat, s.location.lng),
    }))
    .sort((a, b) => a.km - b.km)
    .slice(0, args.limit);
}

function buildHolidayDatasetWithOverride(
  base: HolidayDataset | null,
  instantMs: number,
  isHolidayDate?: IsHolidayDate,
): HolidayDataset | null {
  if (!isHolidayDate) return base;
  // Overlay the +/- 1 day window around instantMs so injected test resolvers
  // or server Redis overrides take precedence over bundled static records.
  const records = { ...(base?.records ?? {}) };
  for (const offsetHours of [-24, 0, 24]) {
    const dateStr = tehranParts(instantMs + offsetHours * 3_600_000).dateStr;
    const isHol = isHolidayDate(dateStr);
    const prev = records[dateStr];
    records[dateStr] = {
      gregorianDate: dateStr,
      jalaliDate: prev?.jalaliDate ?? "0000-00-00",
      state: isHol ? "holiday" : "non-holiday",
      kind: isHol ? (prev?.kind ?? "official") : "unknown",
    };
  }
  return {
    version: base?.version ?? "override",
    generatedAt: base?.generatedAt ?? "",
    lastSuccessfulSync: base?.lastSuccessfulSync ?? "",
    validFrom: base?.validFrom ?? "1970-01-01",
    validThrough: base?.validThrough ?? "2099-12-31",
    source: base?.source ?? "override",
    coverage: base?.coverage ?? "override",
    records,
  };
}

function buildPathHopsAndSegments(
  city: Exclude<CityId, "tehran">,
  path: NonNullable<ReturnType<NonNullable<ReturnType<typeof getUntimedCityPlanner>>["findPath"]>>,
) {
  const planner = getUntimedCityPlanner(city)!;
  const hops: { from: string; to: string; line: number }[] = [];
  const segments: RegionalRouteSegment[] = path.legs.map((leg, i) => {
    const line = parseLineNumber(leg.lineId);
    for (let j = 1; j < leg.stationIds.length; j++) {
      hops.push({ from: leg.stationIds[j - 1], to: leg.stationIds[j], line });
    }
    const terminal =
      planner.getTerminal(
        leg.lineId,
        leg.stationIds[0],
        leg.stationIds[leg.stationIds.length - 1],
      ) ?? leg.stationIds[leg.stationIds.length - 1];
    return {
      line,
      routeId: `${city}:route:${line}-core`,
      stations: leg.stationIds,
      terminal,
      changeFromPrevious:
        i === 0 ? { type: "none" } : { type: "line_transfer" },
    };
  });
  return { hops, segments };
}

export function planRegionalCityRoute(args: {
  city: Exclude<CityId, "tehran">;
  fromId: string;
  toId: string;
  departAtParam?: string;
  arriveByParam?: string;
  now?: Date;
  holidays?: HolidayDataset | null;
  isHolidayDate?: IsHolidayDate;
}): RegionalRouteOutcome | null {
  const { city, fromId, toId, departAtParam, arriveByParam } = args;
  const origin = findCityStation(city, fromId);
  const destination = findCityStation(city, toId);
  if (!origin || !destination) return null;

  const meta = getCityMeta(city);
  if (!meta) {
    return { ok: false, status: 400, error: `Unknown city '${city}'.` };
  }

  // Mashhad has NO verified timetable — strictly refuse timing parameters and
  // return path-only results without inventing travel times or arrivals.
  if (!meta.timing) {
    if (departAtParam !== undefined || arriveByParam !== undefined) {
      return {
        ok: false,
        status: 400,
        error: MASHHAD_TIMING_UNAVAILABLE_ERROR,
      };
    }
    const planner = getUntimedCityPlanner(city);
    const path = planner?.findPath(origin.id, destination.id);
    if (!path) return null;
    const { hops, segments } = buildPathHopsAndSegments(city, path);
    const legs: RouteLeg[] = path.legs.map((leg) => ({
      from: leg.stationIds[0],
      to: leg.stationIds[leg.stationIds.length - 1],
      line: parseLineNumber(leg.lineId),
      departAt: null,
      arriveAt: null,
      timing: "unavailable",
      stops: leg.stationIds.map((station) => ({ station, time: null })),
    }));
    return {
      ok: true,
      route: {
        city,
        origin,
        destination,
        timeMode: "none",
        status: "path_only",
        timing: "unavailable",
        stops: path.stops,
        transfers: path.transfers.length,
        travelTimeMinutes: null,
        departedAt: null,
        estimatedArrival: null,
        breakdownSeconds: null,
        path: path.stationIds,
        hops,
        segments,
        legs,
        legTiming: legs.map(() => "unavailable"),
        scheduleNote:
          "Timetable unavailable (path only — verified station & transfer sequence without travel times)",
      },
    };
  }

  // Timetabled regional cities (Isfahan, Tabriz).
  if (departAtParam !== undefined && arriveByParam !== undefined) {
    return { ok: false, status: 400, error: CONFLICTING_TIMES_ERROR };
  }
  let instantMs = (args.now ?? new Date()).getTime();
  let timeMode: "now" | "depart" | "arrive" = "now";
  if (departAtParam !== undefined) {
    const parsed = parseDepartAtParam(departAtParam);
    if (!parsed) {
      return { ok: false, status: 400, error: INVALID_DEPART_AT_ERROR };
    }
    instantMs = parsed.getTime();
    timeMode = "depart";
  } else if (arriveByParam !== undefined) {
    const parsed = parseDepartAtParam(arriveByParam);
    if (!parsed) {
      return { ok: false, status: 400, error: INVALID_ARRIVE_BY_ERROR };
    }
    instantMs = parsed.getTime();
    timeMode = "arrive";
  }

  const planner = getUntimedCityPlanner(city);
  const path = planner?.findPath(origin.id, destination.id);
  if (!path) return null;

  const { hops, segments } = buildPathHopsAndSegments(city, path);
  const dataset = buildHolidayDatasetWithOverride(
    args.holidays !== undefined ? args.holidays : BUNDLED_HOLIDAY_DATASET,
    instantMs,
    args.isHolidayDate,
  );
  const arriveBy = timeMode === "arrive";

  if (city === "isfahan") {
    const published = findIsfahanTrips(origin.id, destination.id, instantMs, dataset, {
      arriveBy,
    });
    const trip = published.applicable && !published.blocked ? published.trips[0] : undefined;
    if (!trip) {
      const legs: RouteLeg[] = path.legs.map((leg) => ({
        from: leg.stationIds[0],
        to: leg.stationIds[leg.stationIds.length - 1],
        line: parseLineNumber(leg.lineId),
        departAt: null,
        arriveAt: null,
        timing: "no-service",
        stops: leg.stationIds.map((station) => ({ station, time: null })),
      }));
      return {
        ok: true,
        route: {
          city,
          origin,
          destination,
          timeMode,
          status: "no_service",
          timing: "timetable",
          stops: path.stops,
          transfers: path.transfers.length,
          travelTimeMinutes: null,
          departedAt: null,
          estimatedArrival: null,
          breakdownSeconds: null,
          path: path.stationIds,
          hops,
          segments,
          legs,
          legTiming: legs.map(() => "no-service"),
          scheduleNote: published.blocked
            ? "Friday/holiday service · boarding/alighting is unavailable at one of these stations on Fridays/holidays"
            : "No scheduled trains found for this time/date",
        },
      };
    }

    const rawTrip = isfahanServiceData.trips.find((t) => t.id === trip.id);
    const timeByStation = new Map<string, string | null>();
    if (rawTrip) {
      isfahanServiceData.stationIds.forEach((stId, idx) => {
        timeByStation.set(stId, rawTrip.times[idx] ?? null);
      });
    }
    const legs: RouteLeg[] = path.legs.map((leg) => ({
      from: leg.stationIds[0],
      to: leg.stationIds[leg.stationIds.length - 1],
      line: parseLineNumber(leg.lineId),
      departAt: timeByStation.get(leg.stationIds[0]) ?? trip.departure,
      arriveAt:
        timeByStation.get(leg.stationIds[leg.stationIds.length - 1]) ??
        trip.arrival,
      timing: "timetable",
      stops: leg.stationIds.map((station) => ({
        station,
        time: timeByStation.get(station) ?? null,
      })),
    }));
    const waitSeconds = arriveBy
      ? 0
      : Math.max(0, Math.round((trip.departureMs - instantMs) / 1000));
    const rideSeconds = trip.minutes * 60;
    const totalSeconds = waitSeconds + rideSeconds;
    const dayLabel =
      published.serviceId === "friday"
        ? published.holidayAssumption
          ? "Official holiday (provisional Friday pattern)"
          : "Friday"
        : "Saturday–Thursday";
    const scheduleNote =
      `${dayLabel} · timetable-based` +
      (published.calendarUnknown ? " (holiday calendar unconfirmed)" : "");

    return {
      ok: true,
      route: {
        city,
        origin,
        destination,
        timeMode,
        status: "complete",
        timing: "timetable",
        stops: path.stops,
        transfers: path.transfers.length,
        travelTimeMinutes: Math.round(totalSeconds / 60),
        departedAt: trip.departure,
        estimatedArrival: trip.arrival,
        breakdownSeconds: {
          initialWait: waitSeconds,
          ride: rideSeconds,
          transferWalk: 0,
          transferWait: 0,
          trainChangeWait: 0,
          total: totalSeconds,
        },
        path: path.stationIds,
        hops,
        segments,
        legs,
        legTiming: legs.map(() => "timetable"),
        scheduleNote,
      },
    };
  }

  // Tabriz Line 1 timetable.
  const published = findTabrizTrips(origin.id, destination.id, instantMs, dataset, {
    arriveBy,
  });
  const trip = published.trips[0];
  if (!trip) {
    const legs: RouteLeg[] = path.legs.map((leg) => ({
      from: leg.stationIds[0],
      to: leg.stationIds[leg.stationIds.length - 1],
      line: parseLineNumber(leg.lineId),
      departAt: null,
      arriveAt: null,
      timing: "no-service",
      stops: leg.stationIds.map((station) => ({ station, time: null })),
    }));
    return {
      ok: true,
      route: {
        city,
        origin,
        destination,
        timeMode,
        status: "no_service",
        timing: "timetable",
        stops: path.stops,
        transfers: path.transfers.length,
        travelTimeMinutes: null,
        departedAt: null,
        estimatedArrival: null,
        breakdownSeconds: null,
        path: path.stationIds,
        hops,
        segments,
        legs,
        legTiming: legs.map(() => "no-service"),
        scheduleNote:
          "No scheduled trains found for this time/date (provisional Tabriz Line 1 timetable)",
      },
    };
  }

  const rawTrip = tabrizServiceData.trips.find((t) => t.id === trip.id);
  const timeByStation = new Map<string, string | null>();
  if (rawTrip) {
    tabrizServiceData.stationIds.forEach((stId, idx) => {
      timeByStation.set(stId, rawTrip.times[idx] ?? null);
    });
  }
  const legs: RouteLeg[] = path.legs.map((leg) => ({
    from: leg.stationIds[0],
    to: leg.stationIds[leg.stationIds.length - 1],
    line: parseLineNumber(leg.lineId),
    departAt: timeByStation.get(leg.stationIds[0]) ?? trip.departure,
    arriveAt:
      timeByStation.get(leg.stationIds[leg.stationIds.length - 1]) ??
      trip.arrival,
    timing: "timetable",
    stops: leg.stationIds.map((station) => ({
      station,
      time: timeByStation.get(station) ?? null,
    })),
  }));
  const waitSeconds = arriveBy
    ? 0
    : Math.max(0, Math.round((trip.departureMs - instantMs) / 1000));
  const rideSeconds = trip.minutes * 60;
  const totalSeconds = waitSeconds + rideSeconds;
  const dayLabel =
    published.serviceId === "holiday" ? "Friday/holiday" : "Normal weekday";
  const scheduleNote =
    `${dayLabel} · timetable-based (provisional — operator verification pending)` +
    (published.calendarUnknown ? " · holiday calendar unconfirmed" : "");

  return {
    ok: true,
    route: {
      city,
      origin,
      destination,
      timeMode,
      status: "complete",
      timing: "timetable",
      stops: path.stops,
      transfers: path.transfers.length,
      travelTimeMinutes: Math.round(totalSeconds / 60),
      departedAt: trip.departure,
      estimatedArrival: trip.arrival,
      breakdownSeconds: {
        initialWait: waitSeconds,
        ride: rideSeconds,
        transferWalk: 0,
        transferWait: 0,
        trainChangeWait: 0,
        total: totalSeconds,
      },
      path: path.stationIds,
      hops,
      segments,
      legs,
      legTiming: legs.map(() => "timetable"),
      scheduleNote,
    },
  };
}

export function tehranLinesSummary() {
  return LINES.map((l) => l.id);
}
