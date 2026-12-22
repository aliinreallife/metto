import { NextRequest, NextResponse } from "next/server";
import { availableCityIds } from "@/lib/city-availability";
import type { AmenityKey } from "@/lib/geo";
import { findNearbyCityStations, parseCityParam } from "@/lib/mcp/city-service";

const VALID_AMENITIES: AmenityKey[] = [
  "wc",
  "elevator",
  "atm",
  "coffeeShop",
  "fastFood",
  "groceryStore",
  "freeWifi",
  "prayerRoom",
  "parking",
  "police",
];

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const enabledCities = availableCityIds();
  const parsedCity = parseCityParam(searchParams.get("city"), enabledCities, {
    allowAll: true,
  });
  if (!parsedCity.ok) {
    return NextResponse.json({ error: parsedCity.error }, { status: 400 });
  }
  const city = parsedCity.city ?? "all";

  const latStr = searchParams.get("lat");
  const lngStr = searchParams.get("lng");
  const limitStr = searchParams.get("limit");
  const amenitiesStr = searchParams.get("amenities");

  if (!latStr || !lngStr) {
    return NextResponse.json(
      {
        error: "Missing 'lat' and/or 'lng' query parameters",
        usage:
          "GET /api/nearby?lat=35.804&lng=51.433&limit=5&amenities=wc,elevator&city=all",
        validAmenities: VALID_AMENITIES,
      },
      { status: 400 },
    );
  }

  const lat = parseFloat(latStr);
  const lng = parseFloat(lngStr);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json(
      { error: "Invalid lat/lng values" },
      { status: 400 },
    );
  }

  const limit = limitStr
    ? Math.min(Math.max(parseInt(limitStr, 10) || 5, 1), 20)
    : 5;

  let amenities: AmenityKey[] = [];
  if (amenitiesStr) {
    amenities = amenitiesStr.split(",").map((a) => a.trim()) as AmenityKey[];
    const invalid = amenities.filter((a) => !VALID_AMENITIES.includes(a));
    if (invalid.length > 0) {
      return NextResponse.json(
        {
          error: `Invalid amenities: ${invalid.join(", ")}`,
          validAmenities: VALID_AMENITIES,
        },
        { status: 400 },
      );
    }
  }

  const results = findNearbyCityStations({
    lat,
    lng,
    city,
    amenities,
    limit,
    enabledCities,
  });

  return NextResponse.json({
    query: { lat, lng, city, limit, amenities },
    count: results.length,
    stations: results.map(({ station, km }) => ({
      id: station.id,
      city: station.city,
      name: station.name,
      fa: station.fa,
      lines: station.lines,
      lat: station.lat,
      lng: station.lng,
      status: station.status,
      distanceKm: Math.round(km * 100) / 100,
    })),
  });
}
