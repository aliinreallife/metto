import { availableCityIds } from "@/lib/city-availability";
import { getCitySummaries } from "@/lib/mcp/city-service";

export async function GET() {
  const cities = getCitySummaries(availableCityIds());
  return Response.json({
    count: cities.length,
    cities,
  });
}
