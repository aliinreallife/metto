import { NextRequest, NextResponse } from "next/server";
import { availableCityIds } from "@/lib/city-availability";
import { listCityStations, parseCityParam } from "@/lib/mcp/city-service";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const enabledCities = availableCityIds();
  const parsedCity = parseCityParam(searchParams.get("city"), enabledCities, {
    allowAll: true,
  });
  if (!parsedCity.ok) {
    return NextResponse.json({ error: parsedCity.error }, { status: 400 });
  }
  const city = parsedCity.city ?? "tehran";

  const lineParam = searchParams.get("line");
  const search = searchParams.get("search") ?? undefined;
  let line: number | undefined;
  if (lineParam !== null && lineParam !== "") {
    const parsed = parseInt(lineParam, 10);
    if (!Number.isFinite(parsed)) {
      return NextResponse.json(
        { error: "Invalid line number" },
        { status: 400 },
      );
    }
    line = parsed;
  }

  const result = listCityStations({
    city,
    line,
    search,
    enabledCities,
  });

  return NextResponse.json({
    city: result.city,
    count: result.stations.length,
    lines: result.lines,
    stations: result.stations,
  });
}
