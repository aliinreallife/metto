import { NextRequest, NextResponse } from "next/server";
import { availableCityIds } from "@/lib/city-availability";
import {
  findCityStation,
  findNearbyCityStations,
  listAvailableStationIds,
  parseCityParam,
  planRegionalCityRoute,
  resolveCityForRoute,
} from "@/lib/mcp/city-service";
import { getStationLines } from "@/lib/metro/selectors";
import { STATION_MAP } from "@/lib/route";
import {
  parseDepartAtParam,
  planRouteWithSchedule,
} from "@/lib/schedule-server";

function tehranStationPayload(s: NonNullable<ReturnType<typeof STATION_MAP.get>>) {
  return {
    id: s.id,
    city: "tehran" as const,
    name: s.name.en,
    fa: s.name.fa,
    lines: getStationLines(s.id),
    lat: s.location.lat,
    lng: s.location.lng,
    status: s.status,
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const enabledCities = availableCityIds();
  const parsedCity = parseCityParam(searchParams.get("city"), enabledCities);
  if (!parsedCity.ok) {
    return NextResponse.json({ error: parsedCity.error }, { status: 400 });
  }
  const explicitCity =
    parsedCity.city && parsedCity.city !== "all" ? parsedCity.city : undefined;

  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const fromLat = searchParams.get("from_lat");
  const fromLng = searchParams.get("from_lng");
  const toLat = searchParams.get("to_lat");
  const toLng = searchParams.get("to_lng");

  // Resolve origin coordinates when `from` is omitted.
  let rawFrom: string | null = from;
  let fromCoordCity = explicitCity;
  if (!rawFrom && fromLat && fromLng) {
    const lat = parseFloat(fromLat);
    const lng = parseFloat(fromLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return NextResponse.json(
        { error: "Invalid from_lat/from_lng" },
        { status: 400 },
      );
    }
    const nearest = findNearbyCityStations({
      lat,
      lng,
      city: explicitCity ?? "all",
      limit: 1,
      enabledCities,
    });
    if (nearest.length === 0) {
      return NextResponse.json(
        { error: "No stations found near origin coordinates" },
        { status: 404 },
      );
    }
    rawFrom = nearest[0].station.id;
    fromCoordCity = nearest[0].station.city;
  }

  // Resolve destination coordinates when `to` is omitted.
  let rawTo: string | null = to;
  let toCoordCity = explicitCity;
  if (!rawTo && toLat && toLng) {
    const lat = parseFloat(toLat);
    const lng = parseFloat(toLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return NextResponse.json(
        { error: "Invalid to_lat/to_lng" },
        { status: 400 },
      );
    }
    const nearest = findNearbyCityStations({
      lat,
      lng,
      city: explicitCity ?? fromCoordCity ?? "all",
      limit: 1,
      enabledCities,
    });
    if (nearest.length === 0) {
      return NextResponse.json(
        { error: "No stations found near destination coordinates" },
        { status: 404 },
      );
    }
    rawTo = nearest[0].station.id;
    toCoordCity = nearest[0].station.city;
  }

  if (!rawFrom || !rawTo) {
    return NextResponse.json(
      {
        error: "Missing parameters",
        usage: {
          byName:
            "GET /api/route?from={stationId}&to={stationId}&city={tehran|mashhad|isfahan|tabriz}",
          byCoords:
            "GET /api/route?from_lat=35.804&from_lng=51.433&to_lat=35.689&to_lng=51.389",
          byTime:
            "GET /api/route?from={stationId}&to={stationId}&departAt={ISO-8601} (or &arriveBy={ISO-8601}; mutually exclusive; unavailable for mashhad)",
        },
      },
      { status: 400 },
    );
  }

  if (fromCoordCity && toCoordCity && fromCoordCity !== toCoordCity) {
    return NextResponse.json(
      { error: "Origin and destination must belong to the same city." },
      { status: 400 },
    );
  }

  const resolvedCity = resolveCityForRoute({
    explicitCity,
    from: rawFrom,
    to: rawTo,
    defaultCity: fromCoordCity ?? toCoordCity,
    enabledCities,
  });
  if (!resolvedCity.ok) {
    return NextResponse.json({ error: resolvedCity.error }, { status: 400 });
  }
  const city = resolvedCity.city;

  const departAtParam = searchParams.get("departAt") ?? undefined;
  const arriveByParam = searchParams.get("arriveBy") ?? undefined;

  if (city !== "tehran") {
    const origin = findCityStation(city, rawFrom);
    const destination = findCityStation(city, rawTo);
    if (!origin || !destination) {
      return NextResponse.json(
        {
          error: "Station not found",
          city,
          hint: `Use station IDs for '${city}' (e.g. '${listAvailableStationIds(city, 3).join("', '")}')`,
          availableStations: listAvailableStationIds(city, 20),
        },
        { status: 404 },
      );
    }

    const regional = planRegionalCityRoute({
      city,
      fromId: origin.id,
      toId: destination.id,
      departAtParam,
      arriveByParam,
    });
    if (!regional) {
      return NextResponse.json(
        { error: "No route found between these stations", city },
        { status: 404 },
      );
    }
    if (!regional.ok) {
      return NextResponse.json(
        { error: regional.error, city },
        { status: regional.status },
      );
    }

    const r = regional.route;
    return NextResponse.json({
      city: r.city,
      origin: r.origin,
      destination: r.destination,
      timeMode: r.timeMode,
      timing: r.timing,
      route: {
        stops: r.stops,
        transfers: r.transfers,
        estimatedMinutes: r.travelTimeMinutes,
        estimatedArrival: r.estimatedArrival,
        status: r.status,
        departedAt: r.departedAt,
        breakdownSeconds: r.breakdownSeconds,
        legTiming: r.legTiming,
        path: r.path,
        hops: r.hops,
        segments: r.segments,
        legs: r.legs,
        scheduleNote: r.scheduleNote,
      },
    });
  }

  // Tehran (existing response contract preserved + additive `city`).
  const originStation = findCityStation("tehran", rawFrom);
  const destStation = findCityStation("tehran", rawTo);
  const origin = originStation ? STATION_MAP.get(originStation.id) : undefined;
  const destination = destStation ? STATION_MAP.get(destStation.id) : undefined;

  if (!origin || !destination) {
    return NextResponse.json(
      {
        error: "Station not found",
        city: "tehran",
        hint: "Use stable station IDs like 'tajrish', 'darvazeh-dolat', 'tehran-sadeghiyeh' (legacy English names still accepted)",
        availableStations: Array.from(STATION_MAP.keys()).slice(0, 20),
      },
      { status: 404 },
    );
  }

  if (departAtParam !== undefined && !parseDepartAtParam(departAtParam)) {
    return NextResponse.json(
      {
        error:
          "Invalid departAt (expected ISO-8601 datetime with explicit timezone offset or Z)",
      },
      { status: 400 },
    );
  }
  if (arriveByParam !== undefined && !parseDepartAtParam(arriveByParam)) {
    return NextResponse.json(
      {
        error:
          "Invalid arriveBy (expected ISO-8601 datetime with explicit timezone offset or Z)",
      },
      { status: 400 },
    );
  }
  if (departAtParam !== undefined && arriveByParam !== undefined) {
    return NextResponse.json(
      { error: "Specify only one of departAt / arriveBy" },
      { status: 400 },
    );
  }

  const timeMode =
    arriveByParam !== undefined
      ? "arrive"
      : departAtParam !== undefined
        ? "depart"
        : "now";
  const scheduled = await planRouteWithSchedule(origin.id, destination.id, {
    departAtParam,
    arriveByParam,
  });
  if (!scheduled || !scheduled.ok) {
    return NextResponse.json(
      { error: "No route found between these stations", city: "tehran" },
      { status: 404 },
    );
  }
  const result = scheduled.route;

  return NextResponse.json({
    city: "tehran",
    origin: tehranStationPayload(origin),
    destination: tehranStationPayload(destination),
    timeMode,
    timing: "timetable",
    route: {
      stops: result.numStops,
      transfers: result.numTransfers,
      // Backward compatible. When status === "no_service" this covers elapsed
      // time only up to reachableUntil, NOT a final destination ETA.
      estimatedMinutes: Math.round(result.estimatedSeconds / 60),
      estimatedArrival: result.estimatedArrival,
      status: result.status,
      reachableUntilStationId: result.reachableUntilStationId,
      reachableUntil: result.reachableUntil,
      departedAt: result.departedAt,
      breakdownSeconds: {
        initialWait: result.initialWaitSeconds,
        ride: result.rideSeconds,
        transferWalk: result.transferWalkSeconds,
        transferWait: result.transferWaitSeconds,
        trainChangeWait: result.trainChangeWaitSeconds,
        total: result.totalSeconds,
      },
      connections: result.connections,
      legTiming: result.legTiming,
      path: result.path,
      hops: result.hops.map((h) => ({
        from: h.from,
        to: h.to,
        line: h.line,
        routeId: h.route,
        ...(h.branch ? { branchId: h.branch } : {}),
      })),
      segments: result.segments.map((s) => ({
        line: s.line,
        routeId: s.routeId,
        ...(s.branchId ? { branchId: s.branchId } : {}),
        stations: s.stations,
        terminal: s.terminal,
        changeFromPrevious: s.changeFromPrevious,
      })),
      numTrainChanges: result.numTrainChanges,
    },
  });
}
