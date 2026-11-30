"use client";

import { useId, useMemo } from "react";
import { MapPin, Flag, Clock, Zap, Calendar, Ban, Info } from "lucide-react";
import { LINE_COLORS, lineOnColor } from "@/lib/metro/lines";
import type { MetroStation } from "@/lib/metro/types";
import { getStationLines, getOperationalStationLines } from "@/lib/metro/selectors";
import { AMENITY_ICON_MAP } from "@/lib/amenity-icons";
import { AMENITY_LABELS, STRINGS, persianDigits, type Lang } from "@/lib/i18n";
import { geoUrl, formatDistance } from "@/lib/geo";
import {
  getNextDepartures,
  getAllDepartures,
  getCurrentDayType,
} from "@/lib/schedule-utils";
import { useHolidayData } from "@/lib/holidays/use-holiday-data";
import { useScheduleData } from "@/lib/use-schedule-data";

type Props = {
  station: MetroStation;
  lang: Lang;
  distance?: number;
  onSetDest: () => void;
  onShowTimetable?: () => void;
  detailHref?: string;
  detailOfflineFallback?: () => void;
  detailIsOffline?: boolean;
  /** Stretch only in a multi-column station directory. */
  equalHeight?: boolean;
};

export function StationCard({ station, lang, distance, onSetDest, onShowTimetable, detailHref, detailOfflineFallback, detailIsOffline, equalHeight }: Props) {
  const loaded = useScheduleData();
  const { isHolidayDate } = useHolidayData();
  const boardableLines = getOperationalStationLines(station.id);
  const linesKey = boardableLines.join(",");
  const departures = useMemo(() => {
    const grouped = boardableLines.map((line) => ({
      line,
      departures: getNextDepartures(station.id, line, getCurrentDayType(undefined, isHolidayDate), 2),
    }));
    return grouped.filter((g) => g.departures.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- linesKey stands in for the lines array and `loaded` retriggers after the async timetable finishes loading; neither is read inside.
  }, [station.id, linesKey, loaded, isHolidayDate]);
  const canShowTimetable = Boolean(onShowTimetable);
  const hasTimetable = useMemo(() => canShowTimetable && loaded && linesKey.split(",").filter(Boolean).map(Number).some(line =>
    (["saturday_wednesday", "thursday", "friday"] as const).some(day => getAllDepartures(station.id, line, day).length > 0)),
    [canShowTimetable, loaded, linesKey, station.id]);
  return <StationCardView {...{ station, lang, distance, onSetDest, detailHref, detailOfflineFallback, detailIsOffline, equalHeight }}
    onShowTimetable={hasTimetable ? onShowTimetable : undefined}
    lines={getStationLines(station.id).map(line => ({ id: String(line), label: line, color: LINE_COLORS[line], onColor: lineOnColor(line) }))}
    boardableCount={boardableLines.length} scheduleLoading={!loaded && boardableLines.length > 0}
    departures={loaded && departures.length > 0 ? <StationDepartures departures={departures} lang={lang} /> : undefined} />;
}

function StationDepartures({ departures, lang }: { departures: { line: number; departures: ReturnType<typeof getNextDepartures> }[]; lang: Lang }) {
  const isFa = lang === "fa";
  return <div className="border-t border-border px-4 py-2.5">
    <h4 className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
      <Clock aria-hidden="true" className="size-3" />{isFa ? "حرکت بعدی" : "Next"}
    </h4>
    <div className="flex flex-wrap gap-x-3 gap-y-1">{departures.map(g => <div key={g.line} className="flex items-center gap-1.5 text-xs">
      <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center rounded-full text-[8px] font-bold" style={{ backgroundColor: LINE_COLORS[g.line], color: lineOnColor(g.line) }}>{persianDigits(g.line, lang)}</span>
      <span className="tnum font-semibold">{g.departures[0]?.time ? persianDigits(g.departures[0].time, lang) : null}</span>
      {g.departures[0]?.isExpress && <span className="flex items-center gap-0.5 text-amber-600 dark:text-amber-400"><Zap aria-hidden="true" className="size-3" /><span className="text-[9px] font-bold">{isFa ? "سریع السیر" : "express"}</span></span>}
      {g.departures.length > 1 && <span className="tnum text-[10px] text-muted-foreground">{isFa ? "بعدی:" : "+"} {persianDigits(g.departures[1].time, lang)}</span>}
    </div>)}</div>
  </div>;
}

/** Shared station presentation. Source-specific wrappers own timetable hooks. */
export function StationCardView({ station, lang, distance, onSetDest, onShowTimetable, detailHref, detailOfflineFallback, detailIsOffline, lines, boardableCount, scheduleLoading = false, departures, secondaryName, reportedAmenities, equalHeight }: Omit<Props, "station"> & {
  station: Pick<MetroStation, "id" | "name" | "location"> & { status: string; amenities: Partial<MetroStation["amenities"]> };
  lines: { id: string; label: number | string; color: string; onColor: string }[];
  boardableCount: number;
  scheduleLoading?: boolean;
  departures?: React.ReactNode;
  secondaryName?: string;
  reportedAmenities?: Partial<MetroStation["amenities"]>;
}) {
  const t = STRINGS[lang]; const isFa = lang === "fa";
  const reviewOnly = station.status.startsWith("review_");
  const underConstruction = station.status !== "operational" && !reviewOnly;
  const activeAmenities = Object.entries(reportedAmenities ?? station.amenities).filter(([, value]) => value === true);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const constructionId = `station-card-${station.id}-${uid}-construction`;

  return (
    <div data-testid="station-card" className={"flex flex-col rounded-xl border border-border bg-card overflow-hidden" + (equalHeight ? " lg:h-full" : "")}>
      {/* Header with colored line accent */}
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex shrink-0 gap-1">
          {lines.map((l) => (
              <span
                key={l.id}
                className="flex size-8 items-center justify-center rounded-lg text-sm font-bold"
                style={{ backgroundColor: l.color, color: l.onColor }}
              >
              {persianDigits(l.label, lang)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          {detailHref ? (
            <h3>
              <a
                href={detailHref}
                onClick={(event) => {
                  if (!detailOfflineFallback || event.button !== 0 || event.ctrlKey ||
                    event.metaKey || event.shiftKey || event.altKey) return;
                  // SEO guide HTML is deliberately not precached. Never strand an
                  // offline commuter in a failed full-page navigation.
                  const href = event.currentTarget.href;
                  if (navigator.onLine === false) {
                    event.preventDefault();
                    detailOfflineFallback();
                  } else if (detailIsOffline) {
                    event.preventDefault();
                    // A weak connectivity probe may flag an otherwise reachable
                    // site as offline. Try a real document GET before opening
                    // the already-cached station detail sheet.
                    const controller = new AbortController();
                    const timer = window.setTimeout(() => controller.abort(), 1800);
                    void fetch(href, {
                      method: "GET", cache: "no-store", signal: controller.signal,
                    }).then(response => {
                      if (response.ok) window.location.assign(href);
                      else detailOfflineFallback();
                    }).catch(() => detailOfflineFallback())
                      .finally(() => window.clearTimeout(timer));
                  }
                  // Reachable links use native full-document navigation.
                  // This also works before React hydration and keeps the
                  // station URL discoverable to search crawlers.
                }}
                aria-label={isFa ? `جزئیات ایستگاه ${station.name.fa}` : `Station details: ${station.name.en}`}
                className="group flex min-h-11 items-center justify-between gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold leading-tight group-hover:text-primary">
                    {isFa ? station.name.fa : station.name.en}
                  </span>
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {secondaryName ?? (isFa ? station.name.en : station.name.fa)}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary">
                  <Info aria-hidden="true" className="size-3.5" />
                  {isFa ? "جزئیات" : "Details"}
                </span>
              </a>
            </h3>
          ) : (
            <>
              <h3 className="truncate text-sm font-bold leading-tight">
                {isFa ? station.name.fa : station.name.en}
              </h3>
              <p className="truncate text-xs text-muted-foreground">
                {secondaryName ?? (isFa ? station.name.en : station.name.fa)}
              </p>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {reviewOnly && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground/80">{t.cityPreviewLabel}</span>}
          {underConstruction && (
            <span id={constructionId} className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
              <Ban aria-hidden="true" className="size-3" />
              {t.underConstruction}
            </span>
          )}
          {boardableCount > 1 && (
            <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground/80">
              {t.interchange}
            </span>
          )}
          {lines.length > boardableCount && station.status === "operational" && (
            <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground/80">
              {isFa ? "برخی خطوط هنوز فعال نیستند" : "Some lines not open"}
            </span>
          )}
          {distance !== undefined && (
            <span className="text-[10px] text-muted-foreground">
              {formatDistance(distance, lang)}
            </span>
          )}
        </div>
      </div>

      {reviewOnly && <p className="px-4 pb-2 text-xs text-muted-foreground">{station.status === "review_disputed" ? t.cityBoardingDisputed : t.cityBoardingUnknown}</p>}
      {reportedAmenities && <p className="px-4 pb-2 text-[10px] text-muted-foreground">{t.amenitiesReported}</p>}
      {/* Amenities as icon pills */}
      {activeAmenities.length > 0 && (
        <div className="flex flex-wrap gap-1 px-4 pb-2">
          {activeAmenities.map(([key]) => {
            const Icon = AMENITY_ICON_MAP[key];
            const label = AMENITY_LABELS[key]?.[lang] ?? key;
            return (
              <span
                key={key}
                className="inline-flex items-center gap-1 rounded-full bg-muted/60 px-2 py-0.5 text-[10px] text-foreground/80"
                title={label}
              >
                {Icon && <Icon aria-hidden="true" className="size-3 shrink-0 text-primary" />}
                <span className="inline">{label}</span>
              </span>
            );
          })}
        </div>
      )}

      {equalHeight && <div aria-hidden="true" data-testid="station-card-spacer" className="hidden lg:block lg:flex-1" />}
      {scheduleLoading && <div role="status" className="border-t border-border px-4 py-2 text-[10px] text-muted-foreground">{isFa ? "در حال بارگذاری زمان‌بندی..." : "Loading schedule..."}</div>}
      {departures}

      {/* Action buttons */}
      <div data-testid="station-card-actions" className="flex shrink-0 border-t border-border">
        {onShowTimetable && station.status === "operational" && boardableCount > 0 && (
          <button
            type="button"
            onClick={onShowTimetable}
            className="flex flex-1 items-center justify-center gap-1.5 px-2 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <Calendar aria-hidden="true" className="size-3.5" />
            {isFa ? "برنامه" : "Timetable"}
          </button>
        )}
        <a
          href={geoUrl(
            { lat: station.location.lat, lng: station.location.lng },
            isFa ? station.name.fa : station.name.en,
          )}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${t.directions} — ${t.opensInNewTab}`}
          title={t.directions}
          className="flex flex-1 items-center justify-center gap-1.5 border-x border-border px-2 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <MapPin aria-hidden="true" className="size-3.5" />
          {t.directions}
          <span className="sr-only"> ({t.opensInNewTab})</span>
        </a>
        <button
          type="button"
          onClick={onSetDest}
          disabled={underConstruction}
          aria-describedby={underConstruction ? constructionId : undefined}
          className="flex flex-1 items-center justify-center gap-1.5 px-2 py-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <Flag aria-hidden="true" className="size-3.5" />
          {t.setDestination}
        </button>
      </div>
    </div>
  );
}
