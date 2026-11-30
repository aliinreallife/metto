"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import {
  AlarmClock,
  ArrowRight,
  ArrowRightLeft,
  ChevronDown,
  Clock,
  Compass,
  Flag,
  Moon,
  TrainFront,
  Footprints,
  Zap,
  AlertTriangle,
  Loader2,
  LocateFixed,
  History,
} from "lucide-react";
import { LINE_COLORS, lineOnColor } from "@/lib/metro/lines";
import { canBoardAtStation } from "@/lib/metro/selectors";
import { STATION_MAP, type RouteResult } from "@/lib/route";
import { getEramAvoidanceReason } from "@/lib/route-explanations";
import { passengerDirectionTerminal } from "@/lib/passenger-direction";
import { STRINGS, persianDigits, type Lang } from "@/lib/i18n";
import { formatTehranClock } from "@/lib/tehran-time";
import { formatCountdown } from "@/lib/route-planning";
import { formatDistance, formatWalkTime, isLongWalk } from "@/lib/geo";
import { cn } from "@/lib/utils";
import {
  getNextDepartures,
  getCurrentDayType,
  type TripResult,
} from "@/lib/schedule-utils";
import { useHolidayData } from "@/lib/holidays/use-holiday-data";
import { useScheduleData } from "@/lib/use-schedule-data";

/**
 * Dedicated no-service state: the subway cannot complete this journey from
 * the requested start. Reusable across modes — callers decide when to show
 * it; this component bakes in no mode assumptions. The first-train action
 * uses a verified departure supplied by the parent; editing remains available.
 */
export function NoServiceCard({
  lang,
  stationName,
  reachableUntil,
  isOrigin,
  onPlanAnotherTime,
  firstTrainAtMs,
  onFirstTrain,
}: {
  lang: Lang;
  /** Last station with propagated timing (localized display name). */
  stationName: string;
  /** Tehran "HH:MM" until when service reaches stationName. */
  reachableUntil: string;
  /** True when even the origin has no usable onward service. */
  isOrigin: boolean;
  onPlanAnotherTime: () => void;
  firstTrainAtMs?: number | null;
  onFirstTrain?: () => void;
}) {
  const t = STRINGS[lang];
  const isFa = lang === "fa";
  const body = isOrigin
    ? t.noServiceFromOrigin
    : `${t.noServicePartialA} ${stationName} ${t.noServicePartialB} ${persianDigits(reachableUntil, lang)}${isFa ? "، " : ", "}${t.noServicePartialC}`;
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-6 text-center md:gap-3 md:px-6 md:py-8">
      <span className="flex size-11 items-center justify-center rounded-full bg-muted md:size-13">
        <Moon aria-hidden="true" className="size-5 text-muted-foreground md:size-6" />
      </span>
      <h2 className="text-base font-bold md:text-lg">{t.noServiceTitle}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">{body}</p>
      <div className="mt-1 flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
        {firstTrainAtMs !== null && firstTrainAtMs !== undefined && onFirstTrain && (
          <button
            type="button"
            onClick={onFirstTrain}
            className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t.firstTrainDeparture} <span className="tnum" dir="ltr">{persianDigits(formatTehranClock(firstTrainAtMs), lang)}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onPlanAnotherTime}
          className="rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t.planAnotherTime}
        </button>
      </div>
    </div>
  );
}

/**
 * Arrive-by deadline is in the future, but even leaving now cannot make it
 * (proven against the forward Now route, never inferred from a bare null).
 * Reusable and mode-free like NoServiceCard.
 */
export function MissedDeadlineCard({
  lang,
  deadlineMs,
  earliestArrivalMs,
  onEditTime,
  onRouteFromNow,
}: {
  lang: Lang;
  deadlineMs: number;
  earliestArrivalMs: number;
  onEditTime: () => void;
  onRouteFromNow: () => void;
}) {
  const t = STRINGS[lang];
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-6 text-center md:gap-3 md:px-6 md:py-8">
      <span className="flex size-11 items-center justify-center rounded-full bg-muted md:size-13">
        <AlarmClock aria-hidden="true" className="size-5 text-muted-foreground md:size-6" />
      </span>
      <h2 className="text-base font-bold md:text-lg">
        {t.missedTitleA}{" "}
        <span className="tnum">{persianDigits(formatTehranClock(deadlineMs), lang)}</span>{" "}
        {t.missedTitleB}
      </h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        {t.missedBodyA}{" "}
        <span className="tnum font-semibold text-foreground">
          {persianDigits(formatTehranClock(earliestArrivalMs), lang)}
        </span>
        {t.missedBodyB}
      </p>
      <p className="max-w-sm text-xs text-muted-foreground">{t.otherTransportHint}</p>
      <div className="mt-1 flex gap-2">
        <button
          type="button"
          onClick={onEditTime}
          className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t.editTime}
        </button>
        <button
          type="button"
          onClick={onRouteFromNow}
          className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t.routeFromNow}
        </button>
      </div>
    </div>
  );
}

/**
 * Walking beats the metro for this journey: a compact nudge with the walk
 * time and distance. Rendered by the planner above the metro result — the
 * metro route itself stays visible below.
 */
export function WalkSuggestCard({
  lang,
  walkMin,
  distanceKm,
  approximate = true,
  sameStation = false,
}: {
  lang: Lang;
  walkMin: number;
  distanceKm: number;
  approximate?: boolean;
  sameStation?: boolean;
}) {
  const t = STRINGS[lang];
  const longWalk = sameStation && isLongWalk(distanceKm, walkMin);
  return (
    <div
      data-testid="walk-suggest"
      className={cn(
        "flex items-center gap-3 rounded-xl border bg-card px-4 py-3",
        longWalk ? "border-amber-500/40" : "border-border",
      )}
    >
      <span className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-full",
        longWalk ? "bg-amber-500/15" : "bg-primary/15",
      )}>
        {longWalk
          ? <AlertTriangle aria-hidden="true" className="size-5 text-amber-600 dark:text-amber-400" />
          : <Footprints aria-hidden="true" className="size-5 text-primary" />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span className="text-sm font-bold md:text-base">{longWalk ? t.longWalkConsiderTransport : sameStation ? t.walkBetweenPlaces : approximate ? t.walkMaybeFaster : t.walkFaster}</span>
        <span className="tnum text-xs text-muted-foreground md:text-sm">
          {approximate ? "~" : ""}{formatWalkTime(walkMin, lang)} · {formatDistance(distanceKm, lang)} {t.walkDistance}
        </span>
      </div>
    </div>
  );
}

export function RoutePanel({
  route,
  lang,
  plan,
  afterStats,
}: {
  route: RouteResult;
  lang: Lang;
  /** Advanced time plan that produced this route (absent for "now"). */
  plan?: { mode: "depart" | "arrive"; atMs: number };
  /** Optional content placed immediately below the three route summary cards. */
  afterStats?: ReactNode;
}) {
  const loaded = useScheduleData();
  const t = STRINGS[lang];
  const isFa = lang === "fa";
  const scheduleLoading = !loaded;
  const name = (id: string) => {
    const s = STATION_MAP.get(id);
    return s ? (isFa ? s.name.fa : s.name.en) : id;
  };
  const mins = Math.round(route.estimatedSeconds / 60);
  // All connection timing comes from route.ts (source of truth); this panel
  // renders it and never recomputes the timetable.
  const firstWait = Math.round(route.initialWaitSeconds / 60);
  const eramAvoidance = useMemo(() => getEramAvoidanceReason(route), [route]);

  const originNoService = route.legTiming[0] === "no-service";
  const failedConn = route.connections.find((c) => c.status === "no-service");
  const longTransfer = route.connections.find(
    (c) => c.status === "ok" && c.waitSeconds > 15 * 60,
  );
  const longWait = !originNoService && !failedConn && firstWait > 60;

  // NOTE: the no-service branch below is intentionally retained as a
  // defensive fallback for direct/future RoutePanel reuse. The current web
  // planner routes all no_service results to dedicated cards (NoServiceCard)
  // before RoutePanel renders — do not remove this as dead code.
  // Pick the single most important warning (priority: no service > long transfer wait > long origin wait)
  const topWarning = useMemo(() => {
    // 1. No service for a leg (highest priority)
    if (originNoService || failedConn) {
      if (failedConn) {
        return {
          severity: "red" as const,
          message: isFa
            ? `خط ${persianDigits(failedConn.toLineId, lang)} در ${name(failedConn.stationId)} حرکتی ندارد`
            : `No service on L${failedConn.toLineId} at ${name(failedConn.stationId)}`,
        };
      }
      return {
        severity: "red" as const,
        message: isFa ? "حرکتی در ساعت آینده یافت نشد" : "No trains in the next hour",
      };
    }

    // 2. Long wait at transfer (from the propagated connection timing)
    if (longTransfer) {
      const wait = Math.round(longTransfer.waitSeconds / 60);
      return {
        severity: "amber" as const,
        message: isFa
          ? `انتظار ${persianDigits(wait, lang)} دقیقه در ${name(longTransfer.stationId)}`
          : `${wait} min wait at ${name(longTransfer.stationId)}`,
      };
    }

    // 3. Long wait at origin
    if (longWait) {
      return {
        severity: "amber" as const,
        message: `${t.departureIn} ${persianDigits(firstWait, lang)} ${t.minEst}`,
      };
    }

    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, firstWait, isFa, lang]);

  return (
    <TimetabledJourneyFrame lang={lang}
      stationCount={route.numStops + 1}
      waitMinutes={firstWait} travelMinutes={mins - firstWait}
      arrival={route.estimatedArrival ?? "—"} departedAtMs={route.departedAtMs}
      originName={name(route.path[0])}
      arriveBy={plan?.mode === "arrive"} loading={scheduleLoading}
      warning={topWarning}
      note={route.legTiming.includes("estimated") ? t.fallbackTimeNote : t.timeNote}
      afterStats={afterStats}>
      {eramAvoidance && (
        <aside data-testid="eram-route-explanation" aria-label={isFa ? "دلیل پیشنهاد مسیر" : "Why this route"} className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-3.5 py-3 text-foreground">
          <Footprints aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{isFa ? "چرا این مسیر؟" : "Why this route?"}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {isFa
                ? `این مسیر با تعویض خط بیشتر، پیاده‌روی حدود ${persianDigits(eramAvoidance.eramWalkMinutes, lang)} دقیقه‌ایِ تعویض خط در ارم سبز را دور می‌زند.`
                : `This route changes lines more often to avoid the roughly ${eramAvoidance.eramWalkMinutes}-minute transfer walk at Eram-e Sabz.`}
            </p>
          </div>
        </aside>
      )}
      <ol className="flex flex-col gap-3">
        {route.segments.map((seg, i) => (
          <li key={i} className="flex flex-col gap-2">
            {i > 0 && seg.changeFromPrevious.type === "line_transfer" && (
              <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs font-medium text-muted-foreground" style={{ borderInlineStartColor: LINE_COLORS[seg.line], borderInlineStartWidth: 2 }}>
                <div className="flex items-center gap-2">
                  <Footprints aria-hidden="true" className="size-4 shrink-0" />
                  <span className="min-w-0">
                    {t.transferTo} {persianDigits(seg.line, lang)} {t.via}{" "}
                    {name(seg.stations[0])}
                  </span>
                </div>
                {route.connections[i - 1]?.hasExplicitRule && (
                  <div className="flex items-center gap-2 ps-6">
                    <Footprints aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>
                      {t.walkToLine} {persianDigits(seg.line, lang)} · {t.about}{" "}
                      {persianDigits(
                        Math.round(
                          (route.connections[i - 1]?.walkSeconds ?? 0) / 60,
                        ),
                        lang,
                      )}{" "}
                      {t.minEst}
                    </span>
                  </div>
                )}
              </div>
            )}
            {i > 0 && seg.changeFromPrevious.type === "train_change" && (
              <div className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground">
                <TrainFront aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0">
                  {isFa ? "تعویض قطار" : "Change trains"}{" "}
                  {t.via} {name(seg.stations[0])}
                </span>
              </div>
            )}
            <SegmentCard
              line={seg.line}
              stations={seg.stations}
              terminal={passengerDirectionTerminal({ line: seg.line, routeId: seg.routeId, stations: seg.stations, physicalTerminal: seg.terminal, trainTerminal: route.trips[i]?.train.stops.at(-1)?.stationId })}
              name={name}
              lang={lang}
              showNextTrain={i === 0}
              trip={route.trips[i] ?? undefined}
              isPlanned={plan !== undefined}
            />
          </li>
        ))}
      </ol>
    </TimetabledJourneyFrame>
  );
}

/**
 * Canonical timetable journey layout for Tehran and every city with verified
 * timetable data. Release status (preview/public) never changes this UI.
 * City adapters supply departures and segments, not their own route chrome.
 */
export function TimetabledJourneyFrame({
  lang, stationCount, waitMinutes, travelMinutes, arrival, departedAtMs,
  originName, arriveBy = false, loading = false, warning, note, afterStats, children,
}: {
  lang: Lang;
  stationCount: number; waitMinutes: number; travelMinutes: number;
  arrival: string; departedAtMs: number;
  originName: string; arriveBy?: boolean; loading?: boolean;
  warning?: { severity: "red" | "amber"; message: string } | null;
  note?: string; afterStats?: ReactNode; children: ReactNode;
}) {
  const t = STRINGS[lang];
  const activeWarning = warning === undefined && waitMinutes > 60
    ? { severity: "amber" as const, message: `${t.departureIn} ${persianDigits(waitMinutes, lang)} ${t.minEst}` }
    : warning;
  return (
    <div className="flex flex-col gap-3 md:gap-4">
      {loading && <div role="status" className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <Loader2 aria-hidden="true" className="size-3 animate-spin" />
        {lang === "fa" ? "در حال بارگذاری زمان‌بندی..." : "Loading schedule..."}
      </div>}
      {arriveBy && originName && (
        <div data-testid="plan-banner" className="flex items-center gap-2.5 rounded-xl bg-primary px-3.5 py-2.5 text-primary-foreground">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-foreground/20">
            <AlarmClock aria-hidden="true" className="size-4" />
          </span>
          <p className="min-w-0 flex-1 truncate text-sm font-medium md:text-base">
            <CountdownLine lang={lang} stationName={originName} targetMs={departedAtMs} />
          </p>
        </div>
      )}
      <RouteSummaryStats lang={lang} stationCount={stationCount} waitMinutes={waitMinutes}
        travelMinutes={travelMinutes} arrival={arrival} departedAtMs={departedAtMs} />
      {afterStats}
      {activeWarning && (
        <div role={activeWarning.severity === "red" ? "alert" : "status"}
          className={activeWarning.severity === "red"
            ? "flex items-center gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400"
            : "flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-600 dark:text-amber-400"}>
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0">{activeWarning.message}</span>
        </div>
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {children}
    </div>
  );
}

/** Shared expired-plan state: the same actions and visual hierarchy in every city. */
export function PastTimeNotice({ lang, mode, onUseNow, onEditTime }: {
  lang: Lang; mode: "depart" | "arrive";
  onUseNow: () => void; onEditTime: () => void;
}) {
  const t = STRINGS[lang];
  return <div role="alert" data-testid="city-time-passed"
    className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-3 md:px-4">
    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
      <History aria-hidden="true" className="size-4 text-muted-foreground" />
    </span>
    <div className="min-w-0 flex-1">
      <p className="text-sm font-bold">{mode === "depart" ? t.timePassedTitle : t.arrivalPassedTitle}</p>
      <p className="text-xs text-muted-foreground">{mode === "depart" ? t.timePassedBody : t.arrivalPassedBody}</p>
    </div>
    <div className="flex shrink-0 flex-col gap-1.5">
      <button type="button" onClick={onUseNow}
        className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {t.useNow}
      </button>
      <button type="button" onClick={onEditTime}
        className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {t.editTime}
      </button>
    </div>
  </div>;
}

/** Same-station empty state shared by all timetable-enabled route planners. */
export function SameStationNotice({ lang, fromSelected, sameStation = true }: { lang: Lang; fromSelected: boolean; sameStation?: boolean }) {
  const t = STRINGS[lang];
  return <div data-testid="same-station-notice"
    className="rounded-lg border border-dashed border-border bg-muted/30 px-3 py-6 text-center text-sm text-muted-foreground md:px-5 md:py-8 md:text-base">
    <p>{sameStation ? t.sameStation : t.pickBoth}</p>
    {!fromSelected && (
      <p className="mt-2 flex flex-wrap items-center justify-center gap-1 text-xs">
        {lang === "fa" ? "یا روی" : "or tap"}
        <LocateFixed aria-hidden="true" className="inline size-3.5 shrink-0" />
        {lang === "fa" ? "ضربه بزنید تا نزدیک‌ترین ایستگاه مبدأ شود" : "to set your nearest station as origin"}
      </p>
    )}
  </div>;
}

/** Shared three-card summary; city adapters supply their own timetable values. */
export function RouteSummaryStats({ lang, stationCount, waitMinutes, travelMinutes, arrival, departedAtMs }: {
  lang: Lang; stationCount: number; waitMinutes: number; travelMinutes: number; arrival: string; departedAtMs?: number;
}) {
  const t = STRINGS[lang]; const isFa = lang === "fa";
  return (
      <div role="group" aria-label={t.routeSummary} tabIndex={-1} data-route-start={departedAtMs}
        className="grid grid-cols-3 gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3 md:gap-4" data-testid="route-summary-stats">
        <Stat
          icon={<TrainFront aria-hidden="true" className="size-5 md:size-6" />}
          value={persianDigits(stationCount, lang)}
          label={isFa ? "ایستگاه" : "stops"}
        />
        <Stat
          icon={<Clock aria-hidden="true" className="size-5" />}
          value={
            waitMinutes > 0 ? (
              <span className="whitespace-nowrap">
                <span className="text-[clamp(0.875rem,3.5vw,1.125rem)] font-semibold text-foreground/80 md:text-2xl">{persianDigits(waitMinutes, lang)}</span>
                <span className="text-xs text-muted-foreground md:text-xl"> + </span>
                <span className="text-[clamp(1rem,4vw,1.25rem)] md:text-2xl">{persianDigits(travelMinutes, lang)}</span>
              </span>
            ) : (
              persianDigits(waitMinutes + travelMinutes, lang)
            )
          }
          label={
            waitMinutes > 0
              ? (isFa ? "انتظار + سفر" : "wait + travel")
              : (isFa ? "دقیقه سفر" : "travel time")
          }
        />
        <Stat
          icon={<Flag aria-hidden="true" className="size-5" />}
          value={persianDigits(arrival, lang)}
          label={isFa ? "رسیدن" : "arrival"}
        />
      </div>
  );
}

/** Station/path summary and shared itinerary, without timetable fields. */
export function PathRoutePanel({ lang, stationCount, legs, name, stationNote, showSummary = true, nextTrip, followingTimes = [], isPlanned = false }: {
  lang: Lang; stationCount: number;
  legs: { line: number; stations: string[]; terminal: string; color: string; onColor: string }[];
  name: (id: string) => string; stationNote?: (id: string) => string | undefined; showSummary?: boolean;
  /** Published departure from a city adapter; never inferred from station distances. */
  nextTrip?: { departure: string; arrival: string; minutes: number };
  followingTimes?: string[]; isPlanned?: boolean;
}) {
  const t = STRINGS[lang]; const isFa = lang === "fa";
  const transferCount = Math.max(0, legs.length - 1);
  return <div className="flex flex-col gap-3 md:gap-4">
    {showSummary && <div role="group" aria-label={t.routeSummary} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 py-1 text-sm font-medium md:text-base" data-testid="route-summary-stats">
      <span className="inline-flex items-center gap-1.5">
        <TrainFront aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span><span className="tnum font-bold">{persianDigits(stationCount, lang)}</span> {t.stops}</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <ArrowRightLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span>{transferCount === 0 ? t.routeDirect : <><span className="tnum font-bold">{persianDigits(transferCount, lang)}</span> {isFa || transferCount !== 1 ? t.transfers : t.transfer}</>}</span>
      </span>
    </div>}
    <ol className="flex flex-col gap-3">{legs.map((leg, index) => <li key={index} className="flex flex-col gap-2">
      {index > 0 && <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs font-medium text-muted-foreground" style={{ borderInlineStartColor: leg.color, borderInlineStartWidth: 2 }}>
        <Footprints aria-hidden="true" className="size-4 shrink-0" />
        <span>{t.transferTo} {persianDigits(leg.line, lang)} {t.via} {name(leg.stations[0])}</span>
      </div>}
      <SegmentView {...leg} name={name} lang={lang} boardable={() => true} stationNote={stationNote}
        showNextTrain={index === 0 && !!nextTrip} publishedTrip={index === 0 ? nextTrip : undefined}
        followingTimes={index === 0 ? followingTimes : []} isPlanned={isPlanned} />
    </li>)}</ol>
  </div>;
}

function Stat({
  icon,
  value,
  label,
  tooltip,
}: {
  icon: React.ReactNode;
  value: React.ReactNode;
  label: string;
  tooltip?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1.5 overflow-hidden rounded-xl border border-border bg-card px-2 py-3 md:px-4 md:py-4">
      <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-lg bg-muted/50 text-muted-foreground md:size-9">{icon}</span>
      <span className="tnum max-w-full whitespace-nowrap text-[clamp(1.125rem,4.8vw,1.5rem)] font-extrabold leading-tight md:text-3xl" title={tooltip}>{value}</span>
      <span className="whitespace-nowrap text-xs text-muted-foreground md:text-base">{label}</span>
    </div>
  );
}

/**
 * Self-ticking countdown line: re-renders only itself every second so the
 * seconds visibly tick. Mount-gated (renders nothing on first paint) so SSR
 * and hydration markup agree on the live clock value.
 */
function CountdownLine({
  lang,
  stationName,
  targetMs,
}: {
  lang: Lang;
  stationName: string;
  targetMs: number;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount gate for client-only live content; rendering the clock on first paint would hydrate mismatched seconds.
    setMounted(true);
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (!mounted) return null;
  const text = formatCountdown(lang, stationName, targetMs - nowMs);
  if (text === null) return null;
  return <span className="tnum">{text}</span>;
}

function SegmentCard(props: SegmentViewProps) {
  const { stations, line } = props;
  const loaded = useScheduleData();
  const { isHolidayDate } = useHolidayData();
  const board = stations[0];
  const nextDep = useMemo(() => getNextDepartures(board, line, getCurrentDayType(undefined, isHolidayDate), 10),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loaded triggers recomputation after the timetable activates.
    [board, line, loaded, isHolidayDate]);
  return <SegmentView {...props} nextDep={nextDep} />;
}

type SegmentViewProps = {
  line: number; stations: string[]; terminal: string;
  name: (id: string) => string; lang: Lang; showNextTrain?: boolean;
  trip?: TripResult; isPlanned?: boolean;
  /** Timetable-backed timing for a city using the shared segment UI. */
  publishedTrip?: { departure: string; arrival: string; minutes: number };
  followingTimes?: string[];
};

/** Shared itinerary card, with optional timing supplied by its city adapter. */
export function SegmentView({ line, stations, terminal, name, lang, showNextTrain = false, trip, publishedTrip, followingTimes = [],
  isPlanned = false, color = LINE_COLORS[line], onColor = lineOnColor(line),
  boardable = (id: string) => canBoardAtStation(id, line), nextDep = [], stationNote,
}: SegmentViewProps & { color?: string; onColor?: string; boardable?: (id: string) => boolean;
  nextDep?: ReturnType<typeof getNextDepartures>; stationNote?: (id: string) => string | undefined }) {
  const [open, setOpen] = useState(false);
  const t = STRINGS[lang]; const isFa = lang === "fa";
  const intermediates = stations.slice(1, -1);
  const board = stations[0], alight = stations[stations.length - 1];
  const next = nextDep[0] ?? null;
  const stopsId = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  return (
    <div data-testid="route-segment-card" className="overflow-hidden rounded-xl border border-border bg-card" style={{ borderColor: `color-mix(in srgb, ${color} 22%, var(--color-border))` }}>
      {/* Prominent next train callout - only for first segment */}
      {showNextTrain && (
        <div
          className="flex items-center gap-3 border-b px-4 py-3 md:gap-4 md:px-5 md:py-4"
          style={{ backgroundColor: `color-mix(in srgb, ${color} 8%, var(--color-card))`, borderColor: `color-mix(in srgb, ${color} 18%, var(--color-border))` }}
        >
          <div aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl text-lg font-extrabold tabular-nums md:size-12 md:text-xl" style={{ backgroundColor: `color-mix(in srgb, ${color} 18%, var(--color-card))`, color: `color-mix(in srgb, ${color} 30%, var(--color-foreground))` }}>
            {persianDigits(line, lang)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="tnum text-2xl font-extrabold leading-tight text-foreground md:text-3xl">
                {persianDigits(trip ? trip.departTime : (publishedTrip?.departure ?? next?.time ?? "—"), lang)}
              </span>
              {(trip?.train.isExpress || next?.isExpress) && (
                <span className="flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                  <Zap aria-hidden="true" className="size-3" />
                  {isFa ? "سریع السیر" : "Express"}
                </span>
              )}
            </div>
            <p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground">
              {isFa ? "به سمت" : "→"} {name(terminal)}
              {trip ? (
                <>
                  <span className="mx-1.5">·</span>
                  {isFa ? "رسیدن" : "arrive"} <span className="tnum font-semibold">{persianDigits(trip.arriveTime, lang)}</span>
                  <span className="mx-1.5">·</span>
                  {persianDigits(trip.travelMinutes, lang)}{isFa ? " دقیقه" : " min"}
                </>
              ) : publishedTrip ? (
                <>
                  <span className="mx-1.5">·</span>
                  {isFa ? "رسیدن" : "arrive"} <span className="tnum font-semibold">{persianDigits(publishedTrip.arrival, lang)}</span>
                  <span className="mx-1.5">·</span>
                  {persianDigits(publishedTrip.minutes, lang)}{isFa ? " دقیقه" : " min"}
                </>
              ) : next ? (
                <span className="mx-1.5 text-amber-600 dark:text-amber-400">
                  {isFa ? "حرکتی موجود نیست" : "no service today"}
                </span>
              ) : null}
            </p>
            {(() => {
              // "Then:" reflects live departures from now — hide it on
              // planned journeys where it would contradict the plan.
              if (isPlanned) return null;
              // Source-backed city adapters expose the next published
              // departure, just as Tehran's native schedule lookup does.
              const nextDifferent = next ? nextDep.find((d) => d.time !== next.time) : null;
              const following = publishedTrip
                ? followingTimes.find((time) => time !== publishedTrip.departure)
                : nextDifferent?.time;
              if (!following) return null;
              return (
                <p className="mt-0.5 text-[11px] text-foreground/70">
                  {isFa ? "بعدی:" : "Then:"}{" "}
                  <span className="tnum font-semibold">{persianDigits(following, lang)}</span>
                  {nextDifferent?.isExpress && (
                    <span className="ms-1 text-amber-600 dark:text-amber-400">
                      ({isFa ? "سریع السیر" : "express"})
                    </span>
                  )}
                </p>
              );
            })()}
          </div>
        </div>
      )}

      <div className="flex gap-3 p-4 md:gap-4 md:p-5">
        <div aria-hidden="true" className="flex flex-col items-center pt-1">
          <span
            className="size-4 rounded-full ring-2 ring-offset-2 ring-offset-card md:size-5"
            style={{ backgroundColor: color, color }}
          />
          <span
            className="my-1 w-0.5 flex-1 rounded"
            style={{ backgroundColor: color }}
          />
          <span
            className="size-4 rounded-full md:size-5"
            style={{ backgroundColor: color }}
          />
        </div>
        <div className="min-w-0 flex-1 flex flex-col gap-2 md:gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold md:px-3 md:py-1.5 md:text-sm"
              style={{ backgroundColor: `color-mix(in srgb, ${color} 14%, var(--color-card))`, color: `color-mix(in srgb, ${color} 30%, var(--color-foreground))` }}
            >
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
              {t.line} {persianDigits(line, lang)}
            </span>
            <span
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-foreground md:px-3 md:py-2 md:text-sm"
              style={{ backgroundColor: `color-mix(in srgb, ${color} 9%, var(--color-card))` }}
            >
              <Compass aria-hidden="true" className="size-4 shrink-0" style={{ color: `color-mix(in srgb, ${color} 45%, var(--color-foreground))` }} />
              <span className="shrink-0">{t.towards}</span>
              <span className="min-w-0 flex-1 truncate font-bold" title={name(terminal)}>{name(terminal)}</span>
            </span>
          </div>

          {/* route spine: board -- (intermediate ticks) -- alight */}
          <div className="flex min-w-0 items-center gap-2 text-sm md:gap-3 md:text-base">
            <span className="min-w-0 max-w-[38%] shrink truncate text-start font-semibold" title={name(board)}>
              {name(board)}
            </span>
            <div aria-hidden="true" className="relative h-2 min-w-8 flex-1 md:h-3">
              <div
                className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full"
                style={{ backgroundColor: `${color}55` }}
              />
              {stations.length <= 1 ? null : stations.length <= 6 ? (
                <div className="absolute inset-0 flex items-center justify-between px-1">
                  {stations.map((id) => (
                    <span
                      key={id}
                      className="size-2.5 shrink-0 rounded-full border-2 bg-card md:size-3"
                      style={{ borderColor: color }}
                    />
                  ))}
                </div>
              ) : (
                <span
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-bold md:px-3 md:py-1.5 md:text-xs"
                  style={{ backgroundColor: color, color: onColor }}
                >
                  {persianDigits(stations.length - 2, lang)}
                </span>
              )}
            </div>
            <ArrowRight
              aria-hidden="true"
              className="size-4 shrink-0 rtl:rotate-180"
              style={{ color }}
            />
            <span className="min-w-0 max-w-[38%] shrink truncate text-end font-semibold" title={name(alight)}>
              {name(alight)}
            </span>
          </div>

          {intermediates.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                aria-controls={stopsId}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-4 transition-transform motion-reduce:transition-none",
                    open && "rotate-180",
                  )}
                />
                <span>{isFa ? "ایستگاه‌های بین‌راهی" : "Intermediate stops"}</span>
                <span
                  aria-hidden="true"
                  className="h-px flex-1 opacity-40"
                  style={{ backgroundColor: color }}
                />
              </button>
              {open && (
                <ul id={stopsId} className="ms-2 flex flex-col gap-1 border-s-2 border-dashed border-border ps-4 text-xs text-muted-foreground">
                  {intermediates.map((id) => (
                    <li key={id} className="truncate py-0.5">
                      {name(id)}
                      {stationNote?.(id) && <span className="ms-1.5 text-[10px]">({stationNote(id)})</span>}
                      {!boardable(id) && (
                        <span className="ms-1.5 text-[10px]">
                          {isFa ? "(عبور بدون توقف)" : "(passes through)"}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
