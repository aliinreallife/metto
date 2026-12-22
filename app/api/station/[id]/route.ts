import { NextRequest, NextResponse } from "next/server";
import { availableCityIds } from "@/lib/city-availability";
import {
  findCityStation,
  getCityStationNeighbors,
  getLegacyStationIds,
  listAvailableStationIds,
  parseCityParam,
  resolveCityForStation,
} from "@/lib/mcp/city-service";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const decodedId = decodeURIComponent(id);
  const enabledCities = availableCityIds();
  const parsedCity = parseCityParam(
    request.nextUrl.searchParams.get("city"),
    enabledCities,
  );
  if (!parsedCity.ok) {
    return NextResponse.json({ error: parsedCity.error }, { status: 400 });
  }

  const explicitCity =
    parsedCity.city && parsedCity.city !== "all" ? parsedCity.city : undefined;
  const resolved = resolveCityForStation({
    explicitCity,
    id: decodedId,
    enabledCities,
  });
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: 400 });
  }

  const station = findCityStation(resolved.city, decodedId);
  if (!station) {
    return NextResponse.json(
      {
        error: "Station not found",
        city: resolved.city,
        hint: `Use station IDs for '${resolved.city}' (e.g. '${listAvailableStationIds(resolved.city, 3).join("', '")}')`,
        availableStations: listAvailableStationIds(resolved.city, 20),
      },
      { status: 404 },
    );
  }

  return NextResponse.json({
    id: station.id,
    city: station.city,
    legacyIds: getLegacyStationIds(station.city, station.id),
    name: station.name,
    fa: station.fa,
    lines: station.lines,
    lat: station.lat,
    lng: station.lng,
    status: station.status,
    neighbors: getCityStationNeighbors(station.city, station.id),
    amenities: station.amenities,
  });
}
