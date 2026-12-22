// Client-safe WebMCP executors (browser + offline capable).
//
// Same tool surface and wording as the remote MCP servers, but execution goes
// through the client-safe domain path directly (findRoute / regional planners /
// city catalog over bundled & precached datasets) — never by tunneling to /mcp.
// Server-only schedule-server.ts is NOT imported here.
//
// Temporal input contract (mirrors remote MCP exactly): `depart_at` / `arrive_by`
// are the ONLY caller-supplied temporal inputs — optional ISO-8601 instants with
// explicit offset/Z, defaulting to now. The Asia/Tehran service-day timetable is
// derived internally per routing leg. No day_type/is_holiday/weekday input
// exists or is accepted.

import type { CityId } from "../cities";
import { findRoute } from "../route";
import { planRoute, type RouteTimePreference } from "../route-planning";
import type { IsHolidayDate } from "../holidays/types";
import {
  getLocalHolidayDataset,
  getLocalIsHolidayDate,
} from "../holidays/use-holiday-data";
import {
  findCityStation,
  findNearbyCityStations,
  getCityStationNeighbors,
  listAvailableStationIds,
  listCityStations,
  parseCityParam,
  planRegionalCityRoute,
  resolveCityForRoute,
  resolveCityForStation,
} from "./city-service";
import type { WebMCPToolResult } from "./webmcp-types";
import {
  CONFLICTING_TIMES_ERROR,
  INVALID_ARRIVE_BY_ERROR,
  INVALID_DEPART_AT_ERROR,
  SUPPORTED_CITY_IDS,
  TOOL_FIND_NEARBY,
  TOOL_GET_ROUTE,
  TOOL_GET_STATION,
  TOOL_INPUT_SCHEMAS,
  TOOL_LIST_STATIONS,
  buildCanonicalRouteUrl,
  buildRouteLegs,
  formatNearbyText,
  formatNoRouteText,
  formatRouteSummary,
  formatStationListText,
  formatStationText,
  parseDepartAtParam,
  stationListNotFoundText,
  stationNotFoundText,
} from "./tool-defs";
import { buildScheduleNote } from "./schedule-note";

export type ClientExecutorOptions = {
  /** Cooperative cancellation (domain calls are synchronous). */
  signal?: AbortSignal;
  /** Injectable clock (tests). Defaults to now. */
  now?: Date;
  /** Injectable holiday resolver (tests). Defaults to the local dataset. */
  isHolidayDate?: IsHolidayDate;
  /** Active page city when called from WebMCP; falls back to "tehran". */
  defaultCity?: CityId;
  /** Enabled cities in the current deployment. Defaults to all supported cities. */
  enabledCities?: readonly CityId[];
};

function textResult(text: string, structuredContent?: unknown): WebMCPToolResult {
  return {
    content: [{ type: "text", text }],
    ...(structuredContent === undefined ? {} : { structuredContent }),
  };
}

function errorResult(text: string): WebMCPToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}

function checkCancelled(signal?: AbortSignal): WebMCPToolResult | null {
  if (signal?.aborted) return errorResult("Request cancelled.");
  return null;
}

function asRecord(args: unknown): Record<string, unknown> | null {
  if (typeof args !== "object" || args === null || Array.isArray(args)) return null;
  return args as Record<string, unknown>;
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function resolveEnabledCities(opts: ClientExecutorOptions): readonly CityId[] {
  return opts.enabledCities && opts.enabledCities.length > 0
    ? opts.enabledCities
    : SUPPORTED_CITY_IDS;
}

function executeGetRoute(
  args: Record<string, unknown>,
  opts: ClientExecutorOptions,
): WebMCPToolResult {
  const cancelled = checkCancelled(opts.signal);
  if (cancelled) return cancelled;

  const enabledCities = resolveEnabledCities(opts);
  const parsedCity = parseCityParam(args.city, enabledCities);
  if (!parsedCity.ok) return errorResult(parsedCity.error);

  const from = asNonEmptyString(args.from);
  const to = asNonEmptyString(args.to);
  if (!from || !to) {
    return errorResult("Missing required parameters: 'from' and 'to' station IDs.");
  }

  const resolvedCity = resolveCityForRoute({
    explicitCity: parsedCity.city === "all" ? undefined : parsedCity.city,
    from,
    to,
    defaultCity: opts.defaultCity,
    enabledCities,
  });
  if (!resolvedCity.ok) return errorResult(resolvedCity.error);
  const city = resolvedCity.city;

  const origin = findCityStation(city, from);
  const dest = findCityStation(city, to);
  if (!origin || !dest) {
    const available = listAvailableStationIds(city, 30);
    return textResult(stationListNotFoundText(available));
  }

  if (args.depart_at !== undefined && typeof args.depart_at !== "string") {
    return errorResult(INVALID_DEPART_AT_ERROR);
  }
  if (args.arrive_by !== undefined && typeof args.arrive_by !== "string") {
    return errorResult(INVALID_ARRIVE_BY_ERROR);
  }

  if (city !== "tehran") {
    const regional = planRegionalCityRoute({
      city,
      fromId: origin.id,
      toId: dest.id,
      departAtParam: args.depart_at as string | undefined,
      arriveByParam: args.arrive_by as string | undefined,
      now: opts.now,
      holidays: getLocalHolidayDataset(),
      isHolidayDate: opts.isHolidayDate,
    });
    if (!regional) {
      return textResult(
        formatNoRouteText(origin.fa, origin.name, dest.fa, dest.name),
      );
    }
    if (!regional.ok) return errorResult(regional.error);

    const { route } = regional;
    const canonicalUrl = buildCanonicalRouteUrl(origin.id, dest.id, city);
    const summary = formatRouteSummary({
      city: route.city,
      originFa: origin.fa,
      originEn: origin.name,
      destFa: dest.fa,
      destEn: dest.name,
      stops: route.stops,
      transfers: route.transfers,
      travelTimeMinutes: route.travelTimeMinutes,
      path: route.path,
      scheduleNote: route.scheduleNote,
      departedAt: route.departedAt,
      estimatedArrival: route.estimatedArrival,
    });
    return textResult(`${summary}\nOpen in metto: ${canonicalUrl}`, {
      city: route.city,
      route: `${origin.fa} (${origin.name}) → ${dest.fa} (${dest.name})`,
      status: route.status,
      timing: route.timing,
      stops: route.stops,
      transfers: route.transfers,
      travelTimeMinutes: route.travelTimeMinutes,
      path: route.path,
      hops: route.hops,
      departedAt: route.departedAt,
      estimatedArrival: route.estimatedArrival,
      legs: route.legs,
      scheduleNote: route.scheduleNote,
      canonicalUrl,
    });
  }

  // Tehran route planning.
  let departAt = opts.now ?? new Date();
  let arriveBy: Date | null = null;
  if (args.depart_at !== undefined && args.arrive_by !== undefined) {
    return errorResult(CONFLICTING_TIMES_ERROR);
  }
  if (args.depart_at !== undefined) {
    const parsed = parseDepartAtParam(args.depart_at as string);
    if (!parsed) return errorResult(INVALID_DEPART_AT_ERROR);
    departAt = parsed;
  }
  if (args.arrive_by !== undefined) {
    const parsed = parseDepartAtParam(args.arrive_by as string);
    if (!parsed) return errorResult(INVALID_ARRIVE_BY_ERROR);
    arriveBy = parsed;
  }

  const isHolidayDate = opts.isHolidayDate ?? getLocalIsHolidayDate();
  const pref: RouteTimePreference =
    arriveBy !== null
      ? { mode: "arrive-by", at: arriveBy }
      : args.depart_at !== undefined
        ? { mode: "depart-at", at: departAt }
        : { mode: "now" };
  // now mode keeps the historical default (opts.now ?? now); explicit modes
  // use the supplied instant.
  const route =
    pref.mode === "now" && opts.now !== undefined
      ? findRoute(origin.id, dest.id, { departAt, isHolidayDate })
      : planRoute(origin.id, dest.id, pref, { isHolidayDate });
  if (!route) {
    return textResult(
      formatNoRouteText(origin.fa, origin.name, dest.fa, dest.name),
    );
  }

  const minutes = Math.round(route.estimatedSeconds / 60);
  // The schedule note describes the journey's own departure (for arrive-by
  // that is the derived origin boarding time, not the requested deadline).
  const scheduleNote = buildScheduleNote(
    new Date(route.departedAtMs),
    isHolidayDate,
    route.legTiming,
  );
  const canonicalUrl = buildCanonicalRouteUrl(origin.id, dest.id, "tehran");
  const summary = formatRouteSummary({
    city: "tehran",
    originFa: origin.fa,
    originEn: origin.name,
    destFa: dest.fa,
    destEn: dest.name,
    stops: route.numStops,
    transfers: route.numTransfers,
    travelTimeMinutes: minutes,
    path: route.path,
    scheduleNote,
    departedAt: route.departedAt,
    estimatedArrival: route.estimatedArrival,
  });
  return textResult(`${summary}\nOpen in metto: ${canonicalUrl}`, {
    city: "tehran",
    route: `${origin.fa} (${origin.name}) → ${dest.fa} (${dest.name})`,
    status: route.status,
    timing: "timetable",
    stops: route.numStops,
    transfers: route.numTransfers,
    travelTimeMinutes: minutes,
    path: route.path,
    hops: route.hops.map((h) => ({ from: h.from, to: h.to, line: h.line })),
    departedAt: route.departedAt,
    estimatedArrival: route.estimatedArrival,
    legs: buildRouteLegs(route),
    scheduleNote,
    canonicalUrl,
  });
}

function executeListStations(
  args: Record<string, unknown>,
  opts: ClientExecutorOptions,
): WebMCPToolResult {
  const cancelled = checkCancelled(opts.signal);
  if (cancelled) return cancelled;

  const enabledCities = resolveEnabledCities(opts);
  const parsedCity = parseCityParam(args.city, enabledCities, { allowAll: true });
  if (!parsedCity.ok) return errorResult(parsedCity.error);

  const { line, search } = args;
  if (line !== undefined && (typeof line !== "number" || !Number.isFinite(line))) {
    return errorResult("Invalid 'line' (expected a line number).");
  }
  if (search !== undefined && typeof search !== "string") {
    return errorResult("Invalid 'search' (expected a string).");
  }

  const targetCity = parsedCity.city ?? opts.defaultCity ?? "tehran";
  const { stations: results } = listCityStations({
    city: targetCity,
    line,
    search,
    enabledCities,
  });
  const list = results.map((s) =>
    targetCity === "all"
      ? `[${s.city}] ${s.fa} (${s.name}) — Lines: ${s.lines.join(", ")}`
      : `${s.fa} (${s.name}) — Lines: ${s.lines.join(", ")}`,
  );
  return textResult(formatStationListText(results.length, list), {
    city: targetCity,
    count: results.length,
    stations: results.map((s) => ({
      id: s.id,
      city: s.city,
      name: s.name,
      fa: s.fa,
      lines: s.lines,
    })),
  });
}

function executeGetStation(
  args: Record<string, unknown>,
  opts: ClientExecutorOptions,
): WebMCPToolResult {
  const cancelled = checkCancelled(opts.signal);
  if (cancelled) return cancelled;

  const enabledCities = resolveEnabledCities(opts);
  const parsedCity = parseCityParam(args.city, enabledCities);
  if (!parsedCity.ok) return errorResult(parsedCity.error);

  const id = asNonEmptyString(args.id);
  if (!id) return errorResult("Missing required parameter: 'id' station ID.");

  const resolvedCity = resolveCityForStation({
    explicitCity: parsedCity.city === "all" ? undefined : parsedCity.city,
    id,
    defaultCity: opts.defaultCity,
    enabledCities,
  });
  if (!resolvedCity.ok) return errorResult(resolvedCity.error);
  const city = resolvedCity.city;

  const station = findCityStation(city, id);
  if (!station) {
    const available = listAvailableStationIds(city, 30);
    return textResult(stationNotFoundText(id, available));
  }
  const amenityList = Object.entries(station.amenities)
    .filter(([, v]) => v === true)
    .map(([k]) => k);
  const neighbors = getCityStationNeighbors(city, station.id);
  return textResult(
    formatStationText({
      fa: station.fa,
      en: station.name,
      lines: station.lines,
      lat: station.lat,
      lng: station.lng,
      amenities: amenityList,
    }),
    {
      id: station.id,
      city: station.city,
      name: station.name,
      fa: station.fa,
      lines: station.lines,
      coordinates: { lat: station.lat, lng: station.lng },
      connectedTo: neighbors.map((n) => n.stationId),
      amenities: amenityList,
    },
  );
}

function executeFindNearby(
  args: Record<string, unknown>,
  opts: ClientExecutorOptions,
): WebMCPToolResult {
  const cancelled = checkCancelled(opts.signal);
  if (cancelled) return cancelled;

  const enabledCities = resolveEnabledCities(opts);
  const parsedCity = parseCityParam(args.city, enabledCities, { allowAll: true });
  if (!parsedCity.ok) return errorResult(parsedCity.error);

  const { lat, lng, limit } = args;
  // Location is used ONLY from explicit tool input — never browser geolocation.
  if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return errorResult("Invalid 'lat' (expected a latitude between -90 and 90).");
  }
  if (typeof lng !== "number" || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return errorResult("Invalid 'lng' (expected a longitude between -180 and 180).");
  }
  if (
    limit !== undefined &&
    (typeof limit !== "number" || !Number.isFinite(limit))
  ) {
    return errorResult("Invalid 'limit' (expected a number, max 20).");
  }
  const clamped = Math.min(Math.max(Math.floor(limit ?? 5), 1), 20);
  const results = findNearbyCityStations({
    lat,
    lng,
    city: parsedCity.city ?? "all",
    limit: clamped,
    enabledCities,
  });
  const list = results.map(
    (r) =>
      `${r.station.fa} (${r.station.name}, ${r.station.city}) — ${r.km.toFixed(2)} km`,
  );
  return textResult(formatNearbyText(lat, lng, list), {
    results: results.map((r) => ({
      station: {
        id: r.station.id,
        city: r.station.city,
        name: r.station.name,
        fa: r.station.fa,
      },
      distanceKm: r.km,
    })),
  });
}

/**
 * Execute a WebMCP tool by name. Unknown arg shapes and unknown tools are
 * errors, never throws (executors return error results; unexpected exceptions
 * are caught at the boundary so a malformed agent call can't break the page).
 */
export async function executeWebMcpTool(
  name: string,
  args: unknown,
  opts: ClientExecutorOptions = {},
): Promise<WebMCPToolResult> {
  try {
    const record = asRecord(args);
    if (!record) return errorResult("Invalid tool arguments (expected an object).");
    // Unknown properties are rejected, matching the shared schemas'
    // additionalProperties:false (and the strict zod mirrors server-side):
    // the contract has no such inputs and the timetable is derived internally.
    const schema = TOOL_INPUT_SCHEMAS[name];
    if (!schema) return errorResult(`Unknown tool: '${name}'.`);
    const unknown = Object.keys(record).filter(
      (key) => !(key in schema.properties),
    );
    if (unknown.length > 0) {
      return errorResult(
        `Unknown argument(s) for tool '${name}': ${unknown.join(", ")}.`,
      );
    }
    switch (name) {
      case TOOL_GET_ROUTE:
        return executeGetRoute(record, opts);
      case TOOL_LIST_STATIONS:
        return executeListStations(record, opts);
      case TOOL_GET_STATION:
        return executeGetStation(record, opts);
      case TOOL_FIND_NEARBY:
        return executeFindNearby(record, opts);
      default:
        return errorResult(`Unknown tool: '${name}'.`);
    }
  } catch {
    return errorResult("Tool execution failed unexpectedly.");
  }
}
