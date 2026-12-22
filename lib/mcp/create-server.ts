// Shared remote-MCP server implementation (HTTP + stdio).
//
// Server-only: imports node:fs/Redis-backed schedule wiring via
// schedule-server.ts. MUST NOT be imported by client components — WebMCP has
// its own client-safe executors (client-executors.ts) over the same
// tool-defs.ts metadata.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { availableCityIds } from "../city-availability";
import { planRouteWithSchedule } from "../schedule-server";
import {
  findCityStation,
  findNearbyCityStations,
  getCityLines,
  getCityStationNeighbors,
  getCitySummaries,
  listAvailableStationIds,
  listCityStations,
  parseCityParam,
  planRegionalCityRoute,
  resolveCityForRoute,
  resolveCityForStation,
} from "./city-service";
import {
  ARRIVE_BY_DESCRIPTION,
  CITY_DESCRIPTION,
  CITY_FILTER_VALUES,
  CITY_LIST_FILTER_DESCRIPTION,
  CITY_NEARBY_FILTER_DESCRIPTION,
  DEPART_AT_DESCRIPTION,
  FIND_NEARBY_DESCRIPTION,
  FROM_DESCRIPTION,
  GET_ROUTE_DESCRIPTION,
  GET_STATION_DESCRIPTION,
  LAT_DESCRIPTION,
  LIMIT_DESCRIPTION,
  LINE_FILTER_DESCRIPTION,
  LIST_STATIONS_DESCRIPTION,
  LNG_DESCRIPTION,
  METRO_TOOL_ANNOTATIONS,
  SEARCH_DESCRIPTION,
  STATION_ID_DESCRIPTION,
  SUPPORTED_CITY_IDS,
  TO_DESCRIPTION,
  TOOL_DESCRIPTIONS,
  TOOL_FIND_NEARBY,
  TOOL_GET_ROUTE,
  TOOL_GET_STATION,
  TOOL_INPUT_SCHEMAS,
  TOOL_LIST_STATIONS,
  buildRouteLegs,
  formatNearbyText,
  formatNoRouteText,
  formatRouteSummary,
  formatStationListText,
  formatStationText,
  stationListNotFoundText,
  stationNotFoundText,
} from "./tool-defs";

// Zod mirrors of the shared JSON input schemas. Descriptions are pulled from
// tool-defs.ts; parity.test.ts asserts the mirrors never drift from the JSON
// source of truth (property names, required sets, descriptions).
// All four are .strict(): unknown properties are rejected, matching the
// shared schemas' additionalProperties:false (Zod's default would strip).
export const GET_ROUTE_ZOD_SCHEMA = z
  .object({
    city: z.enum(SUPPORTED_CITY_IDS).optional().describe(CITY_DESCRIPTION),
    from: z.string().describe(FROM_DESCRIPTION),
    to: z.string().describe(TO_DESCRIPTION),
    depart_at: z.string().optional().describe(DEPART_AT_DESCRIPTION),
    arrive_by: z.string().optional().describe(ARRIVE_BY_DESCRIPTION),
  })
  .strict();

export const LIST_STATIONS_ZOD_SCHEMA = z
  .object({
    city: z
      .enum(CITY_FILTER_VALUES)
      .optional()
      .describe(CITY_LIST_FILTER_DESCRIPTION),
    line: z.number().optional().describe(LINE_FILTER_DESCRIPTION),
    search: z.string().optional().describe(SEARCH_DESCRIPTION),
  })
  .strict();

export const GET_STATION_ZOD_SCHEMA = z
  .object({
    city: z.enum(SUPPORTED_CITY_IDS).optional().describe(CITY_DESCRIPTION),
    id: z.string().describe(STATION_ID_DESCRIPTION),
  })
  .strict();

export const FIND_NEARBY_ZOD_SCHEMA = z
  .object({
    city: z
      .enum(CITY_FILTER_VALUES)
      .optional()
      .describe(CITY_NEARBY_FILTER_DESCRIPTION),
    lat: z.number().describe(LAT_DESCRIPTION),
    lng: z.number().describe(LNG_DESCRIPTION),
    limit: z.number().optional().describe(LIMIT_DESCRIPTION),
  })
  .strict();

export const MCP_ZOD_INPUT_SCHEMAS = {
  [TOOL_GET_ROUTE]: GET_ROUTE_ZOD_SCHEMA,
  [TOOL_LIST_STATIONS]: LIST_STATIONS_ZOD_SCHEMA,
  [TOOL_GET_STATION]: GET_STATION_ZOD_SCHEMA,
  [TOOL_FIND_NEARBY]: FIND_NEARBY_ZOD_SCHEMA,
} as const;

// Re-export the shared JSON-schema source of truth alongside the zod mirrors
// so tests and WebMCP-adjacent tooling have one import site. (Server code
// paths below use the zod mirrors; the JSON schemas are the contract.)
export { TOOL_DESCRIPTIONS, TOOL_INPUT_SCHEMAS };

export function createMettoMcpServer(): McpServer {
  const server = new McpServer({
    name: "metto-metro",
    version: "1.1.0",
  });

  server.registerTool(
    TOOL_GET_ROUTE,
    {
      description: GET_ROUTE_DESCRIPTION,
      annotations: METRO_TOOL_ANNOTATIONS,
      inputSchema: GET_ROUTE_ZOD_SCHEMA,
      outputSchema: {
        city: z.string(),
        route: z.string(),
        status: z.string().optional(),
        timing: z.string().optional(),
        stops: z.number(),
        transfers: z.number(),
        travelTimeMinutes: z.number().nullable(),
        path: z.array(z.string()),
        hops: z.array(
          z.object({ from: z.string(), to: z.string(), line: z.number() }),
        ),
        departedAt: z.string().nullable(),
        estimatedArrival: z.string().nullable(),
        legs: z.array(
          z.object({
            from: z.string(),
            to: z.string(),
            line: z.number(),
            departAt: z.string().nullable(),
            arriveAt: z.string().nullable(),
            timing: z.string(),
            stops: z.array(
              z.object({
                station: z.string(),
                time: z.string().nullable(),
              }),
            ),
          }),
        ),
      },
    },
    async ({ city: explicitCity, from, to, depart_at, arrive_by }) => {
      const enabledCities = availableCityIds();
      const resolvedCity = resolveCityForRoute({
        explicitCity,
        from,
        to,
        enabledCities,
      });
      if (!resolvedCity.ok) {
        return {
          isError: true as const,
          content: [{ type: "text" as const, text: resolvedCity.error }],
        };
      }
      const city = resolvedCity.city;

      const origin = findCityStation(city, from);
      const dest = findCityStation(city, to);
      if (!origin || !dest) {
        const available = listAvailableStationIds(city, 30);
        return {
          content: [
            { type: "text" as const, text: stationListNotFoundText(available) },
          ],
        };
      }

      if (city === "tehran") {
        const result = await planRouteWithSchedule(origin.id, dest.id, {
          departAtParam: depart_at,
          arriveByParam: arrive_by,
        });
        if (!result || !result.ok) {
          if (result && !result.ok) {
            return {
              isError: true as const,
              content: [{ type: "text" as const, text: result.error }],
            };
          }
          return {
            content: [
              {
                type: "text" as const,
                text: formatNoRouteText(origin.fa, origin.name, dest.fa, dest.name),
              },
            ],
          };
        }

        const minutes = Math.round(result.route.estimatedSeconds / 60);
        return {
          content: [
            {
              type: "text" as const,
              text: formatRouteSummary({
                city: "tehran",
                originFa: origin.fa,
                originEn: origin.name,
                destFa: dest.fa,
                destEn: dest.name,
                stops: result.route.numStops,
                transfers: result.route.numTransfers,
                travelTimeMinutes: minutes,
                path: result.route.path,
                scheduleNote: result.scheduleNote,
                departedAt: result.route.departedAt,
                estimatedArrival: result.route.estimatedArrival,
              }),
            },
          ],
          structuredContent: {
            city: "tehran",
            route: `${origin.fa} (${origin.name}) → ${dest.fa} (${dest.name})`,
            status: result.route.status,
            timing: "timetable",
            stops: result.route.numStops,
            transfers: result.route.numTransfers,
            travelTimeMinutes: minutes,
            path: result.route.path,
            hops: result.route.hops.map((h) => ({
              from: h.from,
              to: h.to,
              line: h.line,
            })),
            departedAt: result.route.departedAt,
            estimatedArrival: result.route.estimatedArrival,
            legs: buildRouteLegs(result.route),
          },
        };
      }

      const regional = planRegionalCityRoute({
        city,
        fromId: origin.id,
        toId: dest.id,
        departAtParam: depart_at,
        arriveByParam: arrive_by,
      });
      if (!regional) {
        return {
          content: [
            {
              type: "text" as const,
              text: formatNoRouteText(origin.fa, origin.name, dest.fa, dest.name),
            },
          ],
        };
      }
      if (!regional.ok) {
        return {
          isError: true as const,
          content: [{ type: "text" as const, text: regional.error }],
        };
      }

      const { route } = regional;
      return {
        content: [
          {
            type: "text" as const,
            text: formatRouteSummary({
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
            }),
          },
        ],
        structuredContent: {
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
        },
      };
    },
  );

  server.registerTool(
    TOOL_LIST_STATIONS,
    {
      description: LIST_STATIONS_DESCRIPTION,
      annotations: METRO_TOOL_ANNOTATIONS,
      inputSchema: LIST_STATIONS_ZOD_SCHEMA,
      outputSchema: {
        city: z.string(),
        count: z.number(),
        stations: z.array(
          z.object({
            id: z.string(),
            city: z.string(),
            name: z.string(),
            fa: z.string(),
            lines: z.array(z.number()),
          }),
        ),
      },
    },
    async ({ city, line, search }) => {
      const enabledCities = availableCityIds();
      const parsedCity = parseCityParam(city, enabledCities, { allowAll: true });
      if (!parsedCity.ok) {
        return {
          isError: true as const,
          content: [{ type: "text" as const, text: parsedCity.error }],
        };
      }
      const targetCity = parsedCity.city ?? "tehran";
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
      return {
        content: [
          {
            type: "text" as const,
            text: formatStationListText(results.length, list),
          },
        ],
        structuredContent: {
          city: targetCity,
          count: results.length,
          stations: results.map((s) => ({
            id: s.id,
            city: s.city,
            name: s.name,
            fa: s.fa,
            lines: s.lines,
          })),
        },
      };
    },
  );

  server.registerTool(
    TOOL_GET_STATION,
    {
      description: GET_STATION_DESCRIPTION,
      annotations: METRO_TOOL_ANNOTATIONS,
      inputSchema: GET_STATION_ZOD_SCHEMA,
      outputSchema: {
        id: z.string(),
        city: z.string(),
        name: z.string(),
        fa: z.string(),
        lines: z.array(z.number()),
        coordinates: z.object({ lat: z.number(), lng: z.number() }),
        connectedTo: z.array(z.string()),
        amenities: z.array(z.string()),
      },
    },
    async ({ city: explicitCity, id }) => {
      const enabledCities = availableCityIds();
      const resolvedCity = resolveCityForStation({
        explicitCity,
        id,
        enabledCities,
      });
      if (!resolvedCity.ok) {
        return {
          isError: true as const,
          content: [{ type: "text" as const, text: resolvedCity.error }],
        };
      }
      const city = resolvedCity.city;
      const station = findCityStation(city, id);
      if (!station) {
        const available = listAvailableStationIds(city, 30);
        return {
          content: [
            { type: "text" as const, text: stationNotFoundText(id, available) },
          ],
        };
      }
      const amenityList = Object.entries(station.amenities)
        .filter(([, v]) => v === true)
        .map(([k]) => k);
      const neighbors = getCityStationNeighbors(city, station.id);
      return {
        content: [
          {
            type: "text" as const,
            text: formatStationText({
              fa: station.fa,
              en: station.name,
              lines: station.lines,
              lat: station.lat,
              lng: station.lng,
              amenities: amenityList,
            }),
          },
        ],
        structuredContent: {
          id: station.id,
          city: station.city,
          name: station.name,
          fa: station.fa,
          lines: station.lines,
          coordinates: { lat: station.lat, lng: station.lng },
          connectedTo: neighbors.map((n) => n.stationId),
          amenities: amenityList,
        },
      };
    },
  );

  server.registerTool(
    TOOL_FIND_NEARBY,
    {
      description: FIND_NEARBY_DESCRIPTION,
      annotations: METRO_TOOL_ANNOTATIONS,
      inputSchema: FIND_NEARBY_ZOD_SCHEMA,
      outputSchema: {
        results: z.array(
          z.object({
            station: z.object({
              id: z.string(),
              city: z.string(),
              name: z.string(),
              fa: z.string(),
            }),
            distanceKm: z.number(),
          }),
        ),
      },
    },
    async ({ city, lat, lng, limit }) => {
      const enabledCities = availableCityIds();
      const parsedCity = parseCityParam(city, enabledCities, { allowAll: true });
      if (!parsedCity.ok) {
        return {
          isError: true as const,
          content: [{ type: "text" as const, text: parsedCity.error }],
        };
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
      return {
        content: [
          { type: "text" as const, text: formatNearbyText(lat, lng, list) },
        ],
        structuredContent: {
          results: results.map((r) => ({
            station: {
              id: r.station.id,
              city: r.station.city,
              name: r.station.name,
              fa: r.station.fa,
            },
            distanceKm: r.km,
          })),
        },
      };
    },
  );

  // Resources

  server.registerResource(
    "cities",
    "metro://cities",
    {
      description:
        "Supported metro cities with names, line/station counts, bounds, and timetable availability",
      mimeType: "application/json",
    },
    async () => ({
      contents: [
        {
          uri: "metro://cities",
          mimeType: "application/json",
          text: JSON.stringify(getCitySummaries(availableCityIds()), null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    "stations",
    "metro://stations",
    {
      description:
        "Full list of metro stations across all enabled cities with names, lines, coordinates, and amenities",
      mimeType: "application/json",
    },
    async (uri) => {
      const enabledCities = availableCityIds();
      const parsed = parseCityParam(uri.searchParams.get("city"), enabledCities, {
        allowAll: true,
      });
      const city = parsed.ok ? (parsed.city ?? "all") : "all";
      const { stations } = listCityStations({ city, enabledCities });
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(stations, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    "lines",
    "metro://lines",
    {
      description: "Metro line information across all enabled cities with colors and station counts",
      mimeType: "application/json",
    },
    async (uri) => {
      const enabledCities = availableCityIds();
      const parsed = parseCityParam(uri.searchParams.get("city"), enabledCities, {
        allowAll: true,
      });
      const city = parsed.ok ? (parsed.city ?? "all") : "all";
      const lines = getCityLines(city, enabledCities);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(lines, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    "station",
    "metro://station/{id}",
    {
      description:
        "Details for a specific station by ID (Tehran slug or '<city>:station:<slug>')",
      mimeType: "application/json",
    },
    async (uri) => {
      const enabledCities = availableCityIds();
      const rawId = decodeURIComponent(
        uri.searchParams.get("id") ?? uri.pathname.split("/").pop() ?? "",
      );
      const parsedCity = parseCityParam(
        uri.searchParams.get("city"),
        enabledCities,
      );
      const explicitCity =
        parsedCity.ok && parsedCity.city !== "all" ? parsedCity.city : undefined;
      const resolved = resolveCityForStation({
        explicitCity,
        id: rawId,
        enabledCities,
      });
      const station = resolved.ok
        ? findCityStation(resolved.city, rawId)
        : null;
      if (!resolved.ok || !station) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify({ error: "Station not found" }),
            },
          ],
        };
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                ...station,
                neighbors: getCityStationNeighbors(resolved.city, station.id),
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  // Prompts

  server.registerPrompt(
    "plan-route",
    {
      description: "Plan a metro route between two stations",
      argsSchema: {
        origin: z.string().describe("Starting station name (English or Farsi)"),
        destination: z
          .string()
          .describe("Ending station name (English or Farsi)"),
        city: z
          .enum(SUPPORTED_CITY_IDS)
          .optional()
          .describe("Optional city slug (tehran, mashhad, isfahan, tabriz)"),
      },
    },
    async ({ origin, destination, city }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Plan a metro route${city ? ` in ${city}` : ""} from ${origin} to ${destination}. Use the get_route tool to find the best path, then summarize the route including number of stops, transfers, and estimated travel time (if timetable data is available for that city).`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "station-info",
    {
      description: "Get detailed information about a metro station",
      argsSchema: {
        station: z.string().describe("Station name (English or Farsi)"),
        city: z
          .enum(SUPPORTED_CITY_IDS)
          .optional()
          .describe("Optional city slug (tehran, mashhad, isfahan, tabriz)"),
      },
    },
    async ({ station, city }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Tell me about ${station} metro station${city ? ` in ${city}` : ""}. Use the get_station tool to get details including lines, amenities, coordinates, and connected stations.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "find-nearest",
    {
      description: "Find the nearest metro station to a location",
      argsSchema: {
        latitude: z.string().describe("Latitude coordinate"),
        longitude: z.string().describe("Longitude coordinate"),
      },
    },
    async ({ latitude, longitude }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Find the nearest metro stations to coordinates ${latitude}, ${longitude}. Use the find_nearby tool and list the closest stations with distances.`,
          },
        },
      ],
    }),
  );

  return server;
}
