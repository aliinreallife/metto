import type { MetadataRoute } from "next";
import { buildLineGuides, lineSeoPath } from "@/lib/line-seo";
import { availableCities, availableCityIds } from "@/lib/city-availability";
import { SEO_CITY_STATIONS, cityStationSeoPath } from "@/lib/station-seo";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = "https://metto.ir";

  return [
    ...buildLineGuides(availableCityIds()).map(guide => ({
      url: `${baseUrl}${lineSeoPath(guide.city, guide.number)}`,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    ...SEO_CITY_STATIONS.map(station => ({
      url: `${baseUrl}${cityStationSeoPath(station.cityId, station.localId)}`,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...[...availableCities().filter(city => city.release === "public").flatMap(city => ["", "/route", "/map", "/stations", "/nearby"]
      // Keep /tehran landing: its city-specific content differs from /. The
      // Tehran app tabs duplicate /route, /map, /stations, /nearby, so their
      // aliases must not be nominated as separate canonical sitemap entries.
      .filter(view => city.slug !== "tehran" || view === "")
      .map(view => `/${city.slug}${view}`)), "/cities", "/cities/map", "/cities/route", "/cities/nearby"].map(path => ({ url: `${baseUrl}${path}`, changeFrequency: "weekly" as const, priority: 0.8 })),
    {
      url: baseUrl,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${baseUrl}/stations`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/nearby`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/map`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/route`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/privacy`,
      changeFrequency: "monthly",
      priority: 0.3,
    },
  ];
}
