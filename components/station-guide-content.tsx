"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, ExternalLink, Map as MapIcon, MapPin, Route as RouteIcon, TrainFront } from "lucide-react";
import { useMetro } from "@/app/providers";
import { StationGuideSchedule } from "@/components/station-guide-schedule";
import { RegionalStationGuideSchedule } from "@/components/regional-station-guide-schedule";
import { AMENITY_ICON_MAP } from "@/lib/amenity-icons";
import { geoUrl } from "@/lib/geo";
import { AMENITY_LABELS, persianDigits } from "@/lib/i18n";
import { getStation } from "@/lib/metro/selectors";
import type { CityStation } from "@/lib/city-catalog";
import type { GuideModel } from "@/lib/station-guide-model";
import { cityStationListPath, cityStationSeoPath } from "@/lib/station-seo";
import type { StationServiceDaySummary, StationTimetableSummary } from "@/lib/station-seo-timetable";
import { getCityMeta } from "@/lib/cities";

export function StationGuideContent({
  station,
  model,
  tehranSummary,
  regionalSummaries,
  lineGuideLinks,
}: {
  station: CityStation;
  model: GuideModel;
  tehranSummary?: StationTimetableSummary | null;
  regionalSummaries?: Record<string, StationServiceDaySummary>;
  lineGuideLinks: Record<string, string>;
}) {
  const { lang } = useMetro();
  const isFa = lang === "fa";
  const city = getCityMeta(station.cityId)!;
  const BackIcon = isFa ? ArrowRight : ArrowLeft;
  const listPath = cityStationListPath(station.cityId);
  const tehranStation = station.cityId === "tehran" ? getStation(station.localId) : undefined;

  // All other cities have no authorized facilities; never turn tentative
  // amenities or unverified reports into public claims.
  const amenities = tehranStation?.amenitiesVerified === false || !tehranStation
    ? [] : Object.entries(tehranStation.amenities).filter(([, value]) => value === true);

  return (
    <div dir={isFa ? "rtl" : "ltr"}
      className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 pb-7 pt-3 sm:gap-4 sm:py-6">
      <nav aria-label={isFa ? "مسیر صفحه" : "Breadcrumb"} className="flex items-center">
        <Link href={`${listPath}?lang=${lang}`} prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">
          <BackIcon aria-hidden="true" className="size-4" />
          {isFa ? "بازگشت به ایستگاه‌ها" : "Back to stations"}
        </Link>
      </nav>

      <header className="rounded-xl border border-border bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div data-testid="station-line-breadcrumb" className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
              <Link href={`/${city.slug}?lang=${lang}`} prefetch={false}
                aria-label={isFa ? `مترو ${city.name.fa}` : `${city.name.en} Metro`}
                className="rounded-sm underline-offset-2 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
                {isFa ? `مترو ${city.name.fa}` : `${city.name.en} Metro`}
              </Link>
              <span aria-hidden="true">/</span>
              {model.lines.some(line => lineGuideLinks[line.id]) ? (
                model.lines.filter(line => lineGuideLinks[line.id]).map((line, index) => (
                  <span key={line.id} className="inline-flex items-center gap-1.5">
                    {index > 0 && <span aria-hidden="true">·</span>}
                    <Link href={lineGuideLinks[line.id] + (isFa ? "" : "?lang=en")} prefetch={false}
                      className="rounded-sm underline-offset-2 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
                      {isFa ? "خط " : "Line "}{persianDigits(line.number, lang)}
                    </Link>
                  </span>
                ))
              ) : (
                <Link href={`${listPath}?lang=${lang}`} prefetch={false}
                  className="rounded-sm underline-offset-2 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
                  {isFa ? "ایستگاه‌ها" : "Stations"}
                </Link>
              )}
            </div>
            <h1 className="text-xl font-extrabold leading-relaxed sm:text-2xl">
              {isFa ? `ایستگاه مترو ${station.names.fa}` : `${station.names.en} Metro Station`}
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground" lang={isFa ? "en" : "fa"}
              dir={isFa ? "ltr" : "rtl"}>
              {isFa ? station.names.en : station.names.fa}
            </p>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2" aria-label={isFa ? "خطوط مترو" : "Metro lines"} data-testid="station-line-badges">
          {model.lines.map(line => {
            const label = (isFa ? "خط " : "Line ") + persianDigits(line.number, lang);
            const href = lineGuideLinks[line.id];
            const className = "inline-flex min-h-11 items-center rounded-lg";
            // Keep the actual line color in the dot; mix the label with the
            // theme foreground so light/yellow lines remain readable in both themes.
            const style = {
              backgroundColor: `color-mix(in srgb, ${line.color} 14%, var(--color-card))`,
              color: `color-mix(in srgb, ${line.color} 30%, var(--color-foreground))`,
            };
            const badge = (
              <span data-testid="station-line-chip" className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold leading-5 transition-colors group-hover:underline underline-offset-2" style={style}>
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: line.color }} />
                {label}
              </span>
            );
            return href ? (
              <Link key={line.id} href={href + (isFa ? "" : "?lang=en")} prefetch={false}
                className={className + " group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"}
                aria-label={isFa ? `مشاهده ${label}` : `View ${label}`}>
                {badge}
              </Link>
            ) : <span key={line.id} className={className}>{badge}</span>;
          })}
        </div>
        {amenities.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3" aria-label={isFa ? "امکانات ثبت‌شده" : "Recorded amenities"}>
            {amenities.map(([key]) => {
              const Icon = AMENITY_ICON_MAP[key];
              return (
                <span key={key} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground">
                  {Icon && <Icon aria-hidden="true" className="size-3.5" />}
                  {AMENITY_LABELS[key as keyof typeof AMENITY_LABELS]?.[lang] ?? key}
                </span>
              );
            })}
          </div>
        )}
      </header>

      <section aria-labelledby="station-line-context" className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center gap-2 px-4 pb-2 pt-4">
          <RouteIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          <h2 id="station-line-context" className="text-sm font-bold">
            {isFa ? "موقعیت در خط" : "Position on the line"}
          </h2>
        </div>
        <div className="space-y-3 px-4 pb-4">
          {model.lines.map(line => {
            const before = model.neighbors.filter(n => n.lineId === line.id && n.side === "before");
            const after = model.neighbors.filter(n => n.lineId === line.id && n.side === "after");
            const directions = model.directions.filter(direction => direction.lineId === line.id);
            const nodes = [
              ...before,
              { id: station.localId, name: station.names, lineId: line.id, side: "current" as const },
              ...after,
            ];
            return (
              <div key={line.id} className="relative overflow-hidden rounded-lg border border-border bg-muted/20 px-3 py-3">
                <div className="mb-3 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold" style={{ color: line.color }}>
                    {isFa ? "خط " : "Line "}{persianDigits(line.number, lang)}
                  </span>
                  {model.terminalLineIds.includes(line.id) && <span className="text-muted-foreground">
                    {isFa ? "ایستگاه پایانی این مسیر" : "Terminal stop on this route"}
                  </span>}
                </div>
                {/* Before is the physical right side in Persian RTL and left
                    in English LTR; after is the opposite. The arrows follow
                    the diagram's actual ordered stops, not text direction. */}
                {directions.length > 0 && (
                  <div className="mb-3 grid grid-cols-2 gap-3" role="group"
                    aria-label={isFa ? "جهت‌های حرکت روی خط" : "Travel direction along the line"}>
                    {(["before", "after"] as const).map(side => {
                      const towards = directions.filter(direction => direction.side === side);
                      const DirectionArrow = side === "before"
                        ? (isFa ? ArrowRight : ArrowLeft)
                        : (isFa ? ArrowLeft : ArrowRight);
                      return (
                        <div key={side} data-testid={`line-direction-${side}`}
                          className={side === "before" ? "flex min-w-0 flex-col items-start gap-1 text-start"
                            : "flex min-w-0 flex-col items-end gap-1 text-end"}>
                          {towards.map(direction => (
                            <div key={`${direction.lineId}:${direction.destinationId}`}
                              className="inline-flex max-w-full items-center gap-1 text-[11px] leading-5">
                              <DirectionArrow aria-hidden="true" className="size-3.5 shrink-0"
                                style={{ color: line.color }} />
                              <span className="min-w-0 text-muted-foreground">
                                {isFa ? "به سمت " : "Toward "}
                                <strong className="font-semibold text-foreground">{direction.name[lang]}</strong>
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="relative">
                  {nodes.length > 1 && (
                    <span aria-hidden="true" className="absolute inset-x-[12%] top-[9px] h-0.5"
                      style={{ backgroundColor: line.color }} />
                  )}
                  <ol className="relative flex items-start justify-around gap-2">
                    {nodes.map(node => {
                      const current = node.id === station.localId;
                      return (
                        <li key={node.id} className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
                          <span aria-hidden="true" className="z-10 block size-[19px] shrink-0 rounded-full border-[3px] border-card"
                            style={{
                              backgroundColor: current ? line.color : "var(--color-card)",
                              boxShadow: `0 0 0 2px ${line.color}`,
                            }} />
                          {current
                            ? <span aria-current="location" className="line-clamp-2 text-xs font-bold">{node.name[lang]}</span>
                            : <Link href={`${cityStationSeoPath(city.slug, node.id)}?lang=${lang}`} prefetch={false}
                                className="line-clamp-2 min-h-9 text-xs font-semibold text-muted-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
                                {node.name[lang]}
                              </Link>}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
            );
          })}
        </div>
        <p className="px-4 pb-3 text-[11px] leading-5 text-muted-foreground">
          {isFa
            ? "ایستگاه‌های مجاور و جهت‌های ثبت‌شدهٔ قطار نمایش داده شده‌اند؛ برای ساعت حرکت هر جهت، برنامه حرکت را بررسی کنید."
            : "Adjacent stops and scheduled train directions are shown; check the timetable for service times in each direction."}
        </p>
      </section>

      {station.cityId === "tehran" && tehranStation
        ? <StationGuideSchedule station={tehranStation} lang={lang} bundledSummary={tehranSummary ?? null} />
        : (station.cityId === "isfahan" || station.cityId === "tabriz")
          ? <RegionalStationGuideSchedule station={station} lang={lang} summaries={regionalSummaries ?? {}} />
          : null}

      <nav aria-label={isFa ? "مسیریابی و نقشه" : "Route and map"}
        className="grid grid-cols-2 gap-2 pt-1">
        <Link href={`${city.slug === "tehran" ? "" : `/${city.slug}`}/route?to=${encodeURIComponent(station.localId)}&lang=${lang}`} prefetch={false}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-primary px-2 py-3 text-center text-xs font-bold leading-5 text-primary-foreground transition-colors hover:brightness-110 focus-visible:outline-2 focus-visible:outline-primary sm:text-sm">
          <RouteIcon aria-hidden="true" className="size-4 shrink-0" />
          {isFa ? "مسیریابی به این ایستگاه" : "Route to this station"}
        </Link>
        <Link href={`${city.slug === "tehran" ? "" : `/${city.slug}`}/map?station=${encodeURIComponent(station.localId)}&lang=${lang}`} prefetch={false}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-border bg-card px-2 py-3 text-center text-xs font-semibold leading-5 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary sm:text-sm">
          <MapIcon aria-hidden="true" className="size-4 shrink-0" />
          {isFa ? "نمایش روی نقشهٔ متو" : "Show on Metto map"}
        </Link>
      </nav>

      <a href={geoUrl(station.location, isFa ? station.names.fa : station.names.en)}
        target="_blank" rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-xs text-muted-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">
        <MapPin aria-hidden="true" className="size-3.5" />
        {isFa ? "موقعیت و مسیر پیاده در نقشهٔ خارجی" : "Walking directions in an external map"}
        <ExternalLink aria-hidden="true" className="size-3.5" />
        <span className="sr-only">{isFa ? "(در پنجره جدید)" : "(opens a new tab)"}</span>
      </a>

      <p className="px-1 text-[11px] leading-5 text-muted-foreground">
        <TrainFront aria-hidden="true" className="me-1 inline size-3.5 align-text-bottom" />
        {isFa
          ? "اطلاعات خطوط و امکانات از داده‌های ثبت‌شدهٔ متو است؛ نبودن یک امکان در فهرست به معنی نبودن آن در ایستگاه نیست."
          : "Lines and facilities use Metto's recorded data. An unlisted facility is not necessarily unavailable."}
      </p>
    </div>
  );
}
