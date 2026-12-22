// Shared MCP/WebMCP tool metadata — client-safe.
//
// Single source of truth for tool names, descriptions, JSON input schemas,
// read-only annotations, departure parsing, and agent-facing message wording.
// Used by the remote MCP servers (HTTP + stdio, via zod mirrors in
// create-server.ts) and by WebMCP (JSON schemas used directly, no zod in the
// browser bundle).
//
// This module MUST stay dependency-free: no node: imports, no MCP SDK, no
// domain imports. Execution differs per runtime (server handlers vs client
// executors); only metadata/validation/wording is shared.

// ---- Tool names (canonical — remote MCP, Smithery, WebMCP all use these) ----

export const TOOL_GET_ROUTE = "get_route";
export const TOOL_LIST_STATIONS = "list_stations";
export const TOOL_GET_STATION = "get_station";
export const TOOL_FIND_NEARBY = "find_nearby";

export const ALL_TOOL_NAMES = [
  TOOL_GET_ROUTE,
  TOOL_LIST_STATIONS,
  TOOL_GET_STATION,
  TOOL_FIND_NEARBY,
] as const;

export const SUPPORTED_CITY_IDS = [
  "tehran",
  "mashhad",
  "isfahan",
  "tabriz",
] as const;

export const CITY_FILTER_VALUES = [
  "tehran",
  "mashhad",
  "isfahan",
  "tabriz",
  "all",
] as const;

// ---- Read-only annotations (v1 tools are non-consequential) ----

export const METRO_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

// ---- Descriptions ----

export const GET_ROUTE_DESCRIPTION =
  "Plan a metro route between two stations in Tehran, Mashhad, Isfahan, or Tabriz. " +
  "Returns stops, transfers, path, and (for Tehran, Isfahan, and Tabriz) timetable-backed travel times and per-stop arrival times (Asia/Tehran HH:MM). " +
  "Mashhad returns a verified station-by-station path only (no timetable timing). " +
  "Departure is an absolute instant: metto automatically derives the correct Iran (Asia/Tehran) " +
  "weekday, Thursday, or Friday/official-holiday timetable from it — never pass a day type. " +
  "Pass arrive_by instead of depart_at to get the latest feasible journey arriving at or before a deadline.";

export const LIST_STATIONS_DESCRIPTION =
  "List metro stations for a city (tehran, mashhad, isfahan, tabriz, or all). Optionally filter by line number or search query.";

export const GET_STATION_DESCRIPTION =
  "Get full details for a single metro station in Tehran, Mashhad, Isfahan, or Tabriz.";

export const FIND_NEARBY_DESCRIPTION =
  "Find the closest metro stations to a GPS coordinate across all supported cities (or filtered to one city).";

// ---- Property descriptions (shared by zod mirrors + JSON schemas) ----

export const CITY_DESCRIPTION =
  "City slug (tehran, mashhad, isfahan, tabriz). Defaults to tehran, or auto-detected from namespaced station IDs such as 'isfahan:station:qods'.";

export const CITY_LIST_FILTER_DESCRIPTION =
  "City slug (tehran, mashhad, isfahan, tabriz, or all). Defaults to tehran.";

export const CITY_NEARBY_FILTER_DESCRIPTION =
  "Optional city filter (tehran, mashhad, isfahan, tabriz, or all). Defaults to all supported cities.";

export const FROM_DESCRIPTION =
  "Origin station ID (e.g. 'tajrish' in Tehran, or 'isfahan:station:qods' / 'qods' with city='isfahan'; station names also accepted)";

export const TO_DESCRIPTION =
  "Destination station ID (e.g. 'tehran-sadeghiyeh' in Tehran, or 'isfahan:station:azadi' / 'azadi' with city='isfahan'; station names also accepted)";

export const DEPART_AT_DESCRIPTION =
  "ISO-8601 departure datetime with explicit timezone offset or Z " +
  "(e.g. '2026-09-07T14:00:00+03:30'). Defaults to now (not supported for Mashhad, which is path-only). " +
  "metto derives the Iran (Asia/Tehran) weekday/Thursday/Friday-or-official-holiday timetable " +
  "automatically from this instant.";

export const ARRIVE_BY_DESCRIPTION =
  "ISO-8601 arrival deadline with explicit timezone offset or Z " +
  "(e.g. '2026-09-07T14:00:00+03:30'). metto returns the latest feasible " +
  "journey reaching the destination at or before this instant, derived from " +
  "the real timetable (never duration subtraction). Mutually exclusive with " +
  "depart_at and not supported for Mashhad.";

export const LINE_FILTER_DESCRIPTION =
  "Filter by line number (e.g. 1-7 in Tehran, 1-2 in Mashhad, 1 in Isfahan/Tabriz)";

export const SEARCH_DESCRIPTION = "Search by name (English or Farsi)";

export const STATION_ID_DESCRIPTION =
  "Station ID (e.g. 'tajrish' in Tehran, or 'mashhad:station:airport' / 'airport' with city='mashhad'; station names also accepted)";

export const LAT_DESCRIPTION = "Latitude";

export const LNG_DESCRIPTION = "Longitude";

export const LIMIT_DESCRIPTION = "Max results (default 5, max 20)";

// ---- JSON input schemas (WebMCP uses these directly) ----

export type JsonInputSchema = {
  type: "object";
  properties: Record<
    string,
    { type: string; description: string; enum?: readonly string[] }
  >;
  required: readonly string[];
  additionalProperties: false;
};

export const GET_ROUTE_INPUT_SCHEMA: JsonInputSchema = {
  type: "object",
  properties: {
    city: {
      type: "string",
      enum: SUPPORTED_CITY_IDS,
      description: CITY_DESCRIPTION,
    },
    from: { type: "string", description: FROM_DESCRIPTION },
    to: { type: "string", description: TO_DESCRIPTION },
    depart_at: { type: "string", description: DEPART_AT_DESCRIPTION },
    arrive_by: { type: "string", description: ARRIVE_BY_DESCRIPTION },
  },
  required: ["from", "to"],
  additionalProperties: false,
};

export const LIST_STATIONS_INPUT_SCHEMA: JsonInputSchema = {
  type: "object",
  properties: {
    city: {
      type: "string",
      enum: CITY_FILTER_VALUES,
      description: CITY_LIST_FILTER_DESCRIPTION,
    },
    line: { type: "number", description: LINE_FILTER_DESCRIPTION },
    search: { type: "string", description: SEARCH_DESCRIPTION },
  },
  required: [],
  additionalProperties: false,
};

export const GET_STATION_INPUT_SCHEMA: JsonInputSchema = {
  type: "object",
  properties: {
    city: {
      type: "string",
      enum: SUPPORTED_CITY_IDS,
      description: CITY_DESCRIPTION,
    },
    id: { type: "string", description: STATION_ID_DESCRIPTION },
  },
  required: ["id"],
  additionalProperties: false,
};

export const FIND_NEARBY_INPUT_SCHEMA: JsonInputSchema = {
  type: "object",
  properties: {
    city: {
      type: "string",
      enum: CITY_FILTER_VALUES,
      description: CITY_NEARBY_FILTER_DESCRIPTION,
    },
    lat: { type: "number", description: LAT_DESCRIPTION },
    lng: { type: "number", description: LNG_DESCRIPTION },
    limit: { type: "number", description: LIMIT_DESCRIPTION },
  },
  required: ["lat", "lng"],
  additionalProperties: false,
};

export const TOOL_INPUT_SCHEMAS: Record<string, JsonInputSchema> = {
  [TOOL_GET_ROUTE]: GET_ROUTE_INPUT_SCHEMA,
  [TOOL_LIST_STATIONS]: LIST_STATIONS_INPUT_SCHEMA,
  [TOOL_GET_STATION]: GET_STATION_INPUT_SCHEMA,
  [TOOL_FIND_NEARBY]: FIND_NEARBY_INPUT_SCHEMA,
};

export const TOOL_DESCRIPTIONS: Record<string, string> = {
  [TOOL_GET_ROUTE]: GET_ROUTE_DESCRIPTION,
  [TOOL_LIST_STATIONS]: LIST_STATIONS_DESCRIPTION,
  [TOOL_GET_STATION]: GET_STATION_DESCRIPTION,
  [TOOL_FIND_NEARBY]: FIND_NEARBY_DESCRIPTION,
};

// ---- Departure parsing (moved here from schedule-server.ts, unchanged) ----

// ISO-8601 datetime with an EXPLICIT timezone (Z or ±hh:mm / ±hhmm).
// Naive timestamps (no offset) are ambiguous and rejected.
const ISO_WITH_TZ =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?([Zz]|[+-]\d{2}:?\d{2})$/;

/**
 * Parse a depart_at/departAt parameter. Returns null for anything that is
 * not ISO-8601 with an explicit timezone offset or Z (e.g. "2026-09-07T14:00:00"
 * is rejected). Callers map null to isError (MCP/WebMCP) or HTTP 400 (REST).
 */
export function parseDepartAtParam(value: string): Date | null {
  if (!ISO_WITH_TZ.test(value.trim())) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// ---- Shared agent-facing wording ----

export const INVALID_DEPART_AT_ERROR =
  "Invalid depart_at (expected ISO-8601 datetime with explicit timezone offset or Z, e.g. 2026-09-07T14:00:00+03:30)";

export const INVALID_ARRIVE_BY_ERROR =
  "Invalid arrive_by (expected ISO-8601 datetime with explicit timezone offset or Z, e.g. 2026-09-07T14:00:00+03:30)";

export const CONFLICTING_TIMES_ERROR =
  "Specify only one of depart_at / arrive_by, not both.";

export const MASHHAD_TIMING_UNAVAILABLE_ERROR =
  "Timetable timing is unavailable for Mashhad; omit depart_at / arrive_by (REST: departAt / arriveBy) to get the station-by-station path.";

export const CROSS_CITY_ROUTE_ERROR =
  "Origin and destination must belong to the same city.";

export function stationListNotFoundText(available: string[]): string {
  return `Station not found. Available: ${available.join(", ")}`;
}

export function stationNotFoundText(id: string, available: string[]): string {
  return `Station '${id}' not found. Available: ${available.join(", ")}`;
}

export function formatRouteSummary(args: {
  city?: string;
  originFa: string;
  originEn: string;
  destFa: string;
  destEn: string;
  stops: number;
  transfers: number;
  travelTimeMinutes: number | null;
  path: string[];
  scheduleNote: string;
  departedAt?: string | null;
  estimatedArrival?: string | null;
}): string {
  return [
    ...(args.city && args.city !== "tehran" ? [`City: ${args.city}`] : []),
    `Route: ${args.originFa} (${args.originEn}) → ${args.destFa} (${args.destEn})`,
    `Stops: ${args.stops}`,
    `Transfers: ${args.transfers}`,
    ...(args.travelTimeMinutes !== null
      ? [`Travel time: ~${args.travelTimeMinutes} min`]
      : []),
    ...(args.departedAt !== undefined && args.departedAt !== null
      ? [`Depart: ${args.departedAt} → Arrive: ${args.estimatedArrival ?? "—"}`]
      : []),
    `Path: ${args.path.join(" → ")}`,
    `Departure schedule: ${args.scheduleNote}`,
  ].join("\n");
}

// ---- Per-stop times for get_route legs (additive output fields) ----

// Structural mirror of the planner result — deliberately dependency-free
// (no domain imports) so this stays client-safe. Accepts RouteResult.
export type RouteLegStop = { station: string; time: string | null };

export type RouteLeg = {
  from: string;
  to: string;
  line: number;
  /** Boarding time (Tehran HH:MM), null when estimated/unserved. */
  departAt: string | null;
  /** Alighting time (Tehran HH:MM), null when estimated/unserved. */
  arriveAt: string | null;
  /** How this leg's timing was derived (timetable/estimated/…). */
  timing: string;
  /** Every station on the leg with its timetable time (null when unknown). */
  stops: RouteLegStop[];
};

type LegTimingSource = {
  segments: { stations: string[]; line: number }[];
  trips: (
    | {
        departTime: string;
        arriveTime: string;
        train: { stops: { stationId: string; time: string }[] };
      }
    | null
  )[];
  legTiming: string[];
};

/**
 * Build per-leg arrival/departure details from a planner result. Purely
 * additive: legs without timetable data keep null times instead of failing.
 */
export function buildRouteLegs(route: LegTimingSource): RouteLeg[] {
  return route.segments.map((segment, i) => {
    const stations = segment.stations;
    const trip = route.trips[i] ?? null;
    const timeByStation = new Map(
      (trip?.train.stops ?? []).map((s) => [s.stationId, s.time]),
    );
    const stops: RouteLegStop[] = stations.map((id) => ({
      station: id,
      time: timeByStation.get(id) ?? null,
    }));
    return {
      from: stations[0],
      to: stations[stations.length - 1],
      line: segment.line,
      departAt: stops[0]?.time ?? trip?.departTime ?? null,
      arriveAt: stops[stops.length - 1]?.time ?? trip?.arriveTime ?? null,
      timing: route.legTiming[i] ?? "estimated",
      stops,
    };
  });
}

export function formatNoRouteText(
  originFa: string,
  originEn: string,
  destFa: string,
  destEn: string,
): string {
  return `No route found between ${originFa} (${originEn}) and ${destFa} (${destEn}).`;
}

export function formatStationText(args: {
  fa: string;
  en: string;
  lines: number[];
  lat: number;
  lng: number;
  amenities: string[];
}): string {
  return [
    `${args.fa} (${args.en})`,
    `Lines: ${args.lines.join(", ")}`,
    `Coordinates: ${args.lat}, ${args.lng}`,
    `Amenities: ${args.amenities.join(", ") || "none"}`,
  ].join("\n");
}

export function formatStationListText(
  count: number,
  lines: string[],
): string {
  return `${count} stations:\n\n${lines.join("\n")}`;
}

export function formatNearbyText(
  lat: number,
  lng: number,
  lines: string[],
): string {
  return `Nearest stations to ${lat}, ${lng}:\n\n${lines.join("\n")}`;
}

// ---- Canonical agent handoff URLs (existing app conventions) ----

/** Shareable route URL — mirrors the web UI (`/?from=&to=` for Tehran, `/<city>/route?from=&to=` for other cities). */
export function buildCanonicalRouteUrl(
  from: string,
  to: string,
  city: string = "tehran",
): string {
  const params = new URLSearchParams({ from, to });
  if (city === "tehran") return `https://metto.ir/?${params.toString()}`;
  return `https://metto.ir/${encodeURIComponent(city)}/route?${params.toString()}`;
}
