import type { Metadata } from "next";
import { use } from "react";
import { notFound } from "next/navigation";
import AppLayout from "@/app/(app)/layout";
import { StationGuideContent } from "@/components/station-guide-content";
import { buildStationGuideModel } from "@/lib/station-guide-model";
import { buildLineGuides, lineSeoPath } from "@/lib/line-seo";
import { availableCityIds } from "@/lib/city-availability";
import {
  getStationTimetableSummarySync, getRegionalStationTimetableSummarySync,
} from "@/lib/station-seo-timetable";
import { unconfirmedLineOne } from "@/lib/station-guide-timing";
import { persianDigits } from "@/lib/i18n";
import { getCityMeta } from "@/lib/cities";
import {
  SEO_CITY_STATIONS, absoluteSeoUrl, breadcrumbsJsonLd,
  getSeoCityStation, safeJsonLd, cityStationBreadcrumbs, stationLabelFa, stationPosition,
  cityStationJsonLd, cityStationPageJsonLd, cityStationSeoPath, cityStationSeoSlug,
} from "@/lib/station-seo";

type Props = { params: Promise<{ city: string; station: string }> };

export const dynamicParams = false;

// Use the exact same eligibility rules as the generated line pages. Do not
// link to an unpublished line, and keep the planner/network model unchanged.
const publishedLines = buildLineGuides(availableCityIds());

/** All published, timed and boardable city stations share this route. */
export function generateStaticParams() {
  return SEO_CITY_STATIONS.map(station => ({
    city: station.cityId,
    station: cityStationSeoSlug(station.cityId, station.localId),
  }));
}

async function resolveStation(params: Props["params"]) {
  const { city, station: id } = await params;
  const station = getSeoCityStation(city, id);
  if (!station) notFound();
  return station;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const station = await resolveStation(params);
  const city = getCityMeta(station.cityId)!;
  const lines = station.operationalLineIds.map(line => `خط ${persianDigits(line.split(":").at(-1)!, "fa")}`);
  const lineLabel = lines.join(" و ");
  const stationLabel = stationLabelFa(station);
  const uncertain = station.cityId === "tehran" && unconfirmedLineOne(station.localId);
  const title = `ایستگاه مترو ${stationLabel} | ${lineLabel}${uncertain ? " و نقشه" : " و ساعت حرکت"}`;
  const sourceStatus = station.cityId === "tabriz"
    ? " زمان‌بندی منتشرشده تبریز در حال بررسی و تأیید است."
    : station.cityId === "isfahan"
      ? " برنامه جمعه و تعطیلات موقت است."
      : "";
  const position = stationPosition(station, buildStationGuideModel(station), "fa");
  const timetable = uncertain
    ? "زمان حرکت قطارهای خط ۱ در این ایستگاه تأیید نشده است."
    : station.cityId === "tehran" && getStationTimetableSummarySync(station.localId)
      ? "ساعت اولین و آخرین قطار هر مقصد را به تفکیک روز ببین."
      : `برنامه حرکت قطارها را ببین.${sourceStatus}`;
  const description = `${position} ${timetable} مسیرت را روی نقشه پیدا کن.`;
  const url = absoluteSeoUrl(cityStationSeoPath(city.slug, station.localId));
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: `ایستگاه مترو ${stationLabel} | متو`,
      description, url, type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: `ایستگاه مترو ${stationLabel} | متو`,
      description,
      images: ["/socialprev.png"],
    },
  };
}

export default function StationGuide({ params }: Props) {
  // Prerendered city/station IDs resolve synchronously. There is no async
  // work in the page body, so Google receives the visible HTML without JS.
  const { city, station: id } = use(params);
  const station = getSeoCityStation(city, id);
  if (!station) notFound();

  const model = buildStationGuideModel(station);
  const lineGuideLinks = Object.fromEntries(publishedLines
    .filter(guide => guide.city === station.cityId && model.lines.some(line => line.number === guide.number))
    .map(guide => [`${guide.city}:line:${guide.number}`, lineSeoPath(guide.city, guide.number)]));
  const tehranSummary = station.cityId === "tehran"
    ? getStationTimetableSummarySync(station.localId) : null;
  const regionalSummaries = station.cityId === "isfahan" || station.cityId === "tabriz"
    ? getRegionalStationTimetableSummarySync(station.cityId, station.id) : undefined;
  const jsonLd = [
    breadcrumbsJsonLd(cityStationBreadcrumbs(station)),
    cityStationPageJsonLd(station),
    cityStationJsonLd(station),
  ];

  return (
    <AppLayout ssrContent>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain bg-background text-foreground">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
        <StationGuideContent station={station} model={model}
          tehranSummary={tehranSummary} regionalSummaries={regionalSummaries} lineGuideLinks={lineGuideLinks} />
      </div>
    </AppLayout>
  );
}
