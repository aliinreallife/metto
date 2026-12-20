import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import AppLayout from "../../(app)/layout";
import { HomePage } from "../../(app)/route/home-page";
import { MapPage } from "../../(app)/map/client";
import { StationsPage } from "../../(app)/stations/client";
import { NearbyPage } from "../../(app)/nearby/client";
import { CityRoute } from "@/components/city-route";
import { CityPreviewNotice } from "@/components/city-preview-notice";
import { getCityMeta, type CityView } from "@/lib/cities";
import { viewMetadata } from "@/lib/seo-metadata";
import { RegionalViewTitle, ViewFallback } from "@/components/seo-view-shell";
import { CityExplorer } from "@/components/city-explorer";
import { availableCities } from "@/lib/city-availability";
import { networkLineSummaries } from "@/lib/network-line-summaries";
const views = ["route", "map", "stations", "nearby"] as const;
export const dynamicParams = false;
export function generateStaticParams() { return availableCities().flatMap(c => views.map(view => ({ city: c.slug, view }))); }
export async function generateMetadata({ params }: { params: Promise<{ city: string; view: string }> }): Promise<Metadata> {
  const { city, view } = await params; const meta = availableCities().find(c => c.slug === city);
  if (!meta || !views.some(v => v === view)) notFound();
  return viewMetadata(meta.slug, view as CityView);
}
export default async function CityApp({ params }: { params: Promise<{ city: string; view: string }> }) {
  const { city, view } = await params;
  if (!availableCities().some(c => c.slug === city) || !views.some(v => v === view)) notFound();
  let content;
  if (city === "tehran") content = view === "route" ? <HomePage /> : view === "map" ? <MapPage /> : view === "stations" ? <StationsPage networkLines={networkLineSummaries("tehran")} /> : <NearbyPage />;
  else {
    const meta = getCityMeta(city)!;
    if (meta.slug === "tehran") notFound();
    content = view === "route" ? <CityRoute key={city} city={meta.slug} embedded /> : <CityExplorer city={meta.slug} view={view as "map" | "stations" | "nearby"} networkLines={view === "stations" ? networkLineSummaries(meta.slug) : undefined} />;
  }
  const meta = getCityMeta(city)!;
  const typedView = view as CityView;
  return <AppLayout ssrContent><CityPreviewNotice city={meta.slug} />
    <Suspense fallback={<ViewFallback city={meta.slug} view={typedView} />}>
      {city !== "tehran" && <RegionalViewTitle city={meta.slug} view={typedView} />}
      {city === "tehran" && (view === "route" || view === "map") && <RegionalViewTitle city="tehran" view={typedView} headingOnly />}
      {content}
    </Suspense>
  </AppLayout>;
}
