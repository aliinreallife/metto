"use client";

import { PrivacyLink } from "@/components/privacy-link";

import { viewDocumentTitle } from "@/lib/seo-metadata";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GuideLink } from "@/components/guide-link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  Loader2,
  ExternalLink,
  Database,
  LocateFixed,
  Map as MapIcon,
} from "lucide-react";
import { RoutePlaceCard } from "@/components/route-place-card";
import { RouteFields } from "@/components/route-fields";
import { StationCombobox } from "@/components/station-combobox";
import { SameStationNotice } from "@/components/same-station-notice";
import { TravelTimeCard } from "@/components/travel-time-card";
import { trackAnalytics } from "@/lib/analytics";
import { recordRouteSuccess } from "@/lib/app-rating";
import { useMetro } from "@/app/providers";
import { TabLink } from "@/app/nav";
import { STATION_MAP, findRoute } from "@/lib/route";
import {
  applyTimeParams,
  directWalkVerdict,
  getArriveByViewState,
  parseTimeModeParams,
  planRoute,
  seedNextFiveMinutes,
  type TimeMode,
} from "@/lib/route-planning";
import { tehranMinuteToInstant } from "@/lib/tehran-time";
import { useScheduleData } from "@/lib/use-schedule-data";
import { useHolidayData } from "@/lib/holidays/use-holiday-data";
import { reverseGeocode, shortPlaceLabel } from "@/lib/geocoding";
import {
  nearestStations,
  haversineKm,
  buildMapHref,
  encodePlacePin,
  parsePlaceParam,
} from "@/lib/geo";
import { STRINGS, type Lang } from "@/lib/i18n";
import { useConnectivity } from "@/lib/offline/use-connectivity";
import {
  classifyGeoError,
  getCurrentPositionTolerant,
  type GeoErrorKind,
} from "@/lib/geolocation";
import { LocationErrorActions } from "@/components/location-error";
import { useRouteClock } from "@/lib/use-route-clock";
import { firstTehranTrainForRoute } from "@/lib/first-tehran-train";
import { useTripWalking } from "@/lib/walking/use-walking-route";
import type { WalkingRoute } from "@/lib/walking/route";

// Keep the empty planner synchronous. Result modules remain in the
// service worker precache, including for a first journey started offline.
// Give each dynamic import a local Suspense boundary. Otherwise switching
// from a missed deadline to a journey can suspend the entire planner,
// including the URL update and the bottom tabs, until the chunk resolves.
const loading = () => null;
const StationDetail = dynamic(() => import("@/components/station-detail").then(m => m.StationDetail), { loading });
const LastTrainRide = dynamic(() => import("@/components/last-train-ride").then(m => m.LastTrainRide), { loading });
const RideDemo = dynamic(() => import("@/components/ride-controls").then(m => m.RideDemo), { loading });
const RatePromptHost = dynamic(() => import("@/components/rate-prompt").then(m => m.RatePromptHost), { loading });
const RouteActions = dynamic(() => import("@/components/route-actions").then(m => m.RouteActions), { loading });
const WalkingRouteInfo = dynamic(() => import("@/components/walking-route-info").then(m => m.WalkingRouteInfo), { loading });
const RoutePanel = dynamic(() => import("@/components/route-panel").then(m => m.RoutePanel), { loading });
const PastTimeNotice = dynamic(() => import("@/components/route-panel").then(m => m.PastTimeNotice), { loading });
const NoServiceCard = dynamic(() => import("@/components/route-panel").then(m => m.NoServiceCard), { loading });
const MissedDeadlineCard = dynamic(() => import("@/components/route-panel").then(m => m.MissedDeadlineCard), { loading });
const WalkSuggestCard = dynamic(() => import("@/components/route-panel").then(m => m.WalkSuggestCard), { loading });

export type PlaceInfo = {
  placeName: string;
  stationId: string;
  distanceKm: number;
  lat: number;
  lng: number;
};

function buildPlaceInfo(
  pin: { lat: number; lng: number; label: string },
  stationId: string | null,
): PlaceInfo | null {
  const station = stationId ? STATION_MAP.get(stationId) : null;
  if (!station) return null;
  return {
    placeName: pin.label,
    stationId: station.id,
    distanceKm: haversineKm(pin.lat, pin.lng, station.location.lat, station.location.lng),
    lat: pin.lat,
    lng: pin.lng,
  };
}

function readStoredPlaceInfo(storageKey: string, stationId: string | null): PlaceInfo | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw || !stationId) return null;
    const pin: unknown = JSON.parse(raw);
    if (
      typeof pin !== "object" ||
      pin === null ||
      !Number.isFinite((pin as { lat: number }).lat) ||
      !Number.isFinite((pin as { lng: number }).lng) ||
      typeof (pin as { label: string }).label !== "string" ||
      (pin as { label: string }).label.length === 0
    ) {
      return null;
    }
    return buildPlaceInfo(pin as { lat: number; lng: number; label: string }, stationId);
  } catch {
    return null;
  }
}

export function HomePage() {
  const { isHolidayDate } = useHolidayData();
  const {
    lang,
    setOriginId: setCtxOrigin,
    setDestId: setCtxDest,
    setOriginPlace: setCtxOriginPlace,
    setDestPlace: setCtxDestPlace,
  } = useMetro();
  const isFa = lang === "fa";
  const t = STRINGS[lang];
  const searchParams = useSearchParams();
  // Shared connectivity state for the offline-safe footer tab links.
  const { state: connectivity } = useConnectivity();

  const initialFrom = searchParams.get("from");
  const initialTo = searchParams.get("to");

  const [originId, setOriginId] = useState<string | null>(initialFrom);
  const [destId, setDestId] = useState<string | null>(initialTo);
  const loaded = useScheduleData(!!originId && !!destId && originId !== destId);

  // Advanced time planning (?timeMode=now|depart|arrive&at=ISO). Old links
  // without time params keep meaning "now".
  const [timeMode, setTimeMode] = useState<TimeMode>(
    () => parseTimeModeParams(searchParams).mode,
  );
  const [planAtMs, setPlanAtMs] = useState<number | null>(
    () => parseTimeModeParams(searchParams).at?.getTime() ?? null,
  );
  const nowMs = useRouteClock();
  // The clock marks stale results; only an explicit refresh replaces a Now journey.

  // Restore place pins from shareable URL params (?oPlat/oPlng/oPlabel…).
  const [originPlaceInfo, setOriginPlaceInfo] = useState<PlaceInfo | null>(() => {
    const pin = parsePlaceParam(searchParams, "oP");
    return pin ? buildPlaceInfo(pin, initialFrom) : null;
  });
  const [destPlaceInfo, setDestPlaceInfo] = useState<PlaceInfo | null>(() => {
    const pin = parsePlaceParam(searchParams, "dP");
    return pin ? buildPlaceInfo(pin, initialTo) : null;
  });

  const [selectionReady, setSelectionReady] = useState(false);
  // Merge persisted selections (localStorage) for anything the URL didn't
  // provide — covers reloads and links shared without place params.
  // (Runs on mount only; URL always wins.)
  useEffect(() => {
    try {
      // Remember that this browser has used the planner: the landing page
      // fast-paths returning visitors straight back here (see welcome-page).
      localStorage.setItem("route.seen", "1");
      if (!searchParams.get("from")) {
        const saved = localStorage.getItem("route.from");
        // eslint-disable-next-line react-hooks/set-state-in-effect -- mount hydration from localStorage (URL wins); initializers would crash on the server or hydrate mismatched selections.
        if (saved) setOriginId(saved);
      }
      if (!searchParams.get("to")) {
        const saved = localStorage.getItem("route.to");
        if (saved) setDestId(saved);
      }
      if (!parsePlaceParam(searchParams, "oP")) {
        const info = readStoredPlaceInfo("route.originPlace", searchParams.get("from") ?? localStorage.getItem("route.from"));
        if (info) setOriginPlaceInfo(info);
      }
      if (!parsePlaceParam(searchParams, "dP")) {
        const info = readStoredPlaceInfo("route.destPlace", searchParams.get("to") ?? localStorage.getItem("route.to"));
        if (info) setDestPlaceInfo(info);
      }
    } catch {
      // Corrupted storage — ignore and start fresh.
    } finally {
      setSelectionReady(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Do not clear the provider's restored trip with pre-hydration nulls.
  // A tap on the map tab must see both endpoints and pins from this commit,
  // even when a newly selected journey is still loading its result panel.
  useLayoutEffect(() => {
    if (!selectionReady) return;
    setCtxOrigin(originId);
    setCtxDest(destId);
  }, [selectionReady, originId, destId, setCtxOrigin, setCtxDest]);
  useLayoutEffect(() => {
    if (!selectionReady) return;
    setCtxOriginPlace(
      originPlaceInfo
        ? { lat: originPlaceInfo.lat, lng: originPlaceInfo.lng, label: originPlaceInfo.placeName }
        : null,
    );
  }, [selectionReady, originPlaceInfo, setCtxOriginPlace]);
  useLayoutEffect(() => {
    if (!selectionReady) return;
    setCtxDestPlace(
      destPlaceInfo
        ? { lat: destPlaceInfo.lat, lng: destPlaceInfo.lng, label: destPlaceInfo.placeName }
        : null,
    );
  }, [selectionReady, destPlaceInfo, setCtxDestPlace]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = isFa ? "fa" : "en";
    document.documentElement.dir = isFa ? "rtl" : "ltr";
  }, [isFa]);

  useEffect(() => {
    document.title = viewDocumentTitle("tehran", "route", lang);
  }, [lang]);

  // Keep share/reload in sync with the displayed trip and time mode.
  useLayoutEffect(() => {
    const params = new URLSearchParams();
    if (originId) params.set("from", originId);
    if (destId) params.set("to", destId);
    if (originPlaceInfo) {
      params.set("op", encodePlacePin({ lat: originPlaceInfo.lat, lng: originPlaceInfo.lng, label: originPlaceInfo.placeName }));
    }
    if (destPlaceInfo) {
      params.set("dp", encodePlacePin({ lat: destPlaceInfo.lat, lng: destPlaceInfo.lng, label: destPlaceInfo.placeName }));
    }
    applyTimeParams(params, timeMode, planAtMs !== null ? new Date(planAtMs) : null);
    const qs = params.toString();
    const url = qs ? `?${qs}` : window.location.pathname;
    if (new URL(url, window.location.href).href !== window.location.href) {
      window.history.replaceState(null, "", url);
    }
  }, [originId, destId, originPlaceInfo, destPlaceInfo, timeMode, planAtMs]);

  // Tick only invalidates advanced-mode routing (past transitions + plan
  // freshness); "now" keeps its historical compute-once behavior.
  const planTick = nowMs;
  // A selected time in the past is never silently clamped: the UI shows an
  // explicit "time has passed" state instead of routing from a moved instant.
  const isPastTime =
    timeMode !== "now" && planAtMs !== null && planAtMs < nowMs;

  const route = useMemo(() => {
    if (!originId || !destId || originId === destId) return null;
    if (isPastTime) return null;
    if (timeMode !== "now") {
      if (planAtMs === null) return null;
      const at = new Date(planAtMs);
      // Holiday-aware: same local resolver the server uses (offline dataset,
      // never a network request inside routing).
      return planRoute(
        originId,
        destId,
        timeMode === "depart" ? { mode: "depart-at", at } : { mode: "arrive-by", at },
        { isHolidayDate },
      );
    }
    // Holiday-aware: same local resolver the server uses (offline dataset,
    // never a network request inside routing).
    return findRoute(originId, destId, { isHolidayDate });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originId, destId, loaded, isHolidayDate, timeMode, planAtMs, planTick]);

  // Forward Now route for arrive-by comparison (classifies a null plan as
  // missed / no_service / generic without inferring from the bare null).
  const nowRoute = useMemo(() => {
    if (timeMode !== "arrive" || isPastTime) return null;
    if (!originId || !destId || originId === destId) return null;
    return findRoute(originId, destId, { isHolidayDate });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originId, destId, loaded, isHolidayDate, timeMode, planTick]);

  const arriveView =
    timeMode === "arrive" && !isPastTime && planAtMs !== null
      ? getArriveByViewState(route, nowRoute, planAtMs)
      : null;

  // A first train must be after the unavailable plan (not merely after now),
  // fit the existing seven-day planner horizon, and complete the full route.
  const firstTrainAtMs = useMemo(() => {
    if (!loaded || !originId || !destId || isPastTime ||
      (route?.status !== "no_service" && arriveView?.kind !== "no_service")) return null;
    return firstTehranTrainForRoute(
      originId, destId, Math.max(nowMs, planAtMs ?? nowMs), nowMs, isHolidayDate,
    );
  }, [loaded, originId, destId, isPastTime, route, arriveView, nowMs, planAtMs, isHolidayDate]);

  // Rating usage: count one success per distinct settled planning that
  // genuinely produced a complete journey. Re-renders of the same route
  // (language, clock ticks, GPS) never recount. Corrupt storage is
  // swallowed inside recordRouteSuccess so planning never breaks.
  const lastCountedRouteKey = useRef<string | null>(null);
  useEffect(() => {
    try {
      if (!route || route.status !== "complete" || isPastTime) return;
      if (arriveView && arriveView.kind !== "planned") return;
      const key = `${originId}|${destId}|${timeMode}|${planAtMs ?? "now"}`;
      if (lastCountedRouteKey.current === key) return;
      lastCountedRouteKey.current = key;
      recordRouteSuccess(new Date());
      trackAnalytics("route_planned");
    } catch {
      // Never break route planning.
    }
  }, [route, arriveView, isPastTime, originId, destId, timeMode, planAtMs]);

  function swap() {
    setOriginId(destId);
    setDestId(originId);
    setOriginPlaceInfo(destPlaceInfo);
    setDestPlaceInfo(originPlaceInfo);
  }

  function useNow() {
    setTimeMode("now");
    setPlanAtMs(null);
  }

  function handlePlaceSelect(place: { lat: number; lng: number; name: string }, asOrigin: boolean) {
    const nearest = nearestStations(place.lat, place.lng, { limit: 1 });
    if (nearest.length === 0) return;

    const station = nearest[0].station;
    const km = haversineKm(place.lat, place.lng, station.location.lat, station.location.lng);
    // Short names keep shared links small; the map shortens them anyway.
    const info: PlaceInfo = {
      placeName: shortPlaceLabel(place.name),
      stationId: station.id,
      distanceKm: km,
      lat: place.lat,
      lng: place.lng,
    };

    if (asOrigin) {
      setOriginId(station.id);
      setOriginPlaceInfo(info);
    } else {
      setDestId(station.id);
      setDestPlaceInfo(info);
    }
  }

  function clearOriginPlace() {
    setOriginPlaceInfo(null);
  }

  function clearDestPlace() {
    setDestPlaceInfo(null);
  }

  return (
    <div className="flex size-full flex-col bg-background text-foreground">
      <div className="relative min-h-0 flex-1">
        <RouteView
          lang={lang}
          originId={originId}
          destId={destId}
          selectedId={selectedId}
          route={route}
          timeMode={timeMode}
          planAtMs={planAtMs}
          nowMs={nowMs}
          isPastTime={isPastTime}
          arriveView={arriveView}
          firstTrainAtMs={firstTrainAtMs}
          setTimeMode={setTimeMode}
          setPlanAtMs={setPlanAtMs}
          onUseNow={useNow}
          setOriginId={setOriginId}
          setDestId={setDestId}
          setSelectedId={setSelectedId}
          originPlaceInfo={originPlaceInfo}
          destPlaceInfo={destPlaceInfo}
          onPlaceSelect={handlePlaceSelect}
          clearOriginPlace={clearOriginPlace}
          clearDestPlace={clearDestPlace}
          onGpsOrigin={(info, onlyIfSameCoords) =>
            setOriginPlaceInfo((prev) => {
              if (!onlyIfSameCoords) return info;
              return prev && prev.lat === info.lat && prev.lng === info.lng ? info : prev;
            })
          }
          swap={swap}
        />
      </div>

      <div className="z-20 hidden flex-wrap items-center justify-start gap-x-4 gap-y-1 border-t border-border bg-card/90 px-4 py-2 backdrop-blur md:flex">
        <a
          href="https://github.com/aliinreallife/metto"
          target="_blank"
          rel="noopener noreferrer"
          className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[10px] transition-colors hover:text-foreground"
        >
          <ExternalLink className="size-3 text-primary" />
          <span className="text-muted-foreground">{t.builtBy}</span>
          <span className="font-semibold text-foreground">aliinreallife</span>
          <span className="sr-only"> ({t.opensInNewTab})</span>
        </a>
        <a
          href="https://github.com/mostafa-kheibary/tehran-metro-data"
          target="_blank"
          rel="noopener noreferrer"
          className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[10px] transition-colors hover:text-foreground"
        >
          <Database className="size-3 text-primary" />
          <span className="text-muted-foreground">{t.dataBy}</span>
          <span className="font-semibold text-foreground">
            mostafa-kheibary
          </span>
          <span className="sr-only"> ({t.opensInNewTab})</span>
        </a>
        {/* Offline-safe tab links: client navigation online, full-document
            navigation from precache offline (same TabLink as the nav). */}
        <TabLink
          href="/#donate"
          connectivity={connectivity}
          className="shrink-0 whitespace-nowrap text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {t.supportLink}
        </TabLink>
        <PrivacyLink className="shrink-0 whitespace-nowrap text-[10px] font-medium text-muted-foreground hover:text-foreground underline-offset-2 hover:underline">{t.privacyLink}</PrivacyLink>
      </div>
    </div>
  );
}

function RouteView({
  lang,
  originId,
  destId,
  selectedId,
  route,
  timeMode,
  planAtMs,
  nowMs,
  isPastTime,
  arriveView,
  firstTrainAtMs,
  setTimeMode,
  setPlanAtMs,
  onUseNow,
  setOriginId,
  setDestId,
  setSelectedId,
  originPlaceInfo,
  destPlaceInfo,
  onPlaceSelect,
  clearOriginPlace,
  clearDestPlace,
  onGpsOrigin,
  swap,
}: {
  lang: Lang;
  originId: string | null;
  destId: string | null;
  selectedId: string | null;
  route: ReturnType<typeof findRoute>;
  timeMode: TimeMode;
  planAtMs: number | null;
  nowMs: number;
  isPastTime: boolean;
  arriveView: ReturnType<typeof getArriveByViewState> | null;
  firstTrainAtMs: number | null;
  setTimeMode: (mode: TimeMode) => void;
  setPlanAtMs: (ms: number | null) => void;
  onUseNow: () => void;
  setOriginId: (id: string | null) => void;
  setDestId: (id: string | null) => void;
  setSelectedId: (id: string | null) => void;
  originPlaceInfo: PlaceInfo | null;
  destPlaceInfo: PlaceInfo | null;
  onPlaceSelect: (place: { lat: number; lng: number; name: string }, asOrigin: boolean) => void;
  clearOriginPlace: () => void;
  clearDestPlace: () => void;
  onGpsOrigin: (info: PlaceInfo, onlyIfSameCoords?: boolean) => void;
  swap: () => void;
}) {
  const t = STRINGS[lang];
  const isFa = lang === "fa";
  const selected = selectedId ? STATION_MAP.get(selectedId) : null;
  const stationDisplayName = (id: string) => {
    const s = STATION_MAP.get(id);
    return s ? (isFa ? s.name.fa : s.name.en) : id;
  };
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState<GeoErrorKind | null>(null);
  // Inline travel-time card expansion (active plans start expanded).
  // Edit-time entry points expand + scroll here instead of opening a modal.
  const [timeExpanded, setTimeExpanded] = useState(() => timeMode !== "now");
  const originStationPoint = originId ? STATION_MAP.get(originId)?.location : null;
  const destStationPoint = destId ? STATION_MAP.get(destId)?.location : null;
  const originPoint = originPlaceInfo ?? originStationPoint;
  const destPoint = destPlaceInfo ?? destStationPoint;
  const walking = useTripWalking(originPoint, destPoint, originStationPoint, destStationPoint, route);
  const walkVerdict = directWalkVerdict({
    origin: originPoint, dest: destPoint,
    sameStation: !!originId && originId === destId,
    metroTotalSeconds: route?.status === "complete" ? route.totalSeconds : null,
    initialWaitSeconds: route?.initialWaitSeconds,
    accessMinutes: walking.accessMinutes,
    walkingRoute: walking.accessApproximate ? null : walking.direct.route,
  });
  const timeCardRef = useRef<HTMLDivElement>(null);
  const gpsLangRef = useRef(lang);
  // Latest lang for the async reverse-geocode callback (read long after render).
  useEffect(() => {
    gpsLangRef.current = lang;
  }, [lang]);

  function expandTimeCard(): void {
    setTimeExpanded(true);
    requestAnimationFrame(() => {
      timeCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  function handleSelectMode(mode: TimeMode): void {
    if (mode === "now") {
      setTimeMode("now");
      setPlanAtMs(null);
      return;
    }
    if (planAtMs === null) {
      const seed = seedNextFiveMinutes(Date.now());
      setPlanAtMs(tehranMinuteToInstant(seed.dateStr, seed.hh * 60 + seed.mm));
    }
    setTimeMode(mode);
  }

  async function locateOrigin() {
    if (!navigator.geolocation) {
      setGpsError("unsupported");
      return;
    }
    setLocating(true);
    setGpsError(null);
    try {
      const { lat: latitude, lng: longitude } =
        await getCurrentPositionTolerant();
      const nearest = nearestStations(latitude, longitude, { limit: 1 });
      if (nearest.length === 0) {
        setLocating(false);
        return;
      }
      const station = nearest[0].station;
      // GPS origin becomes a place-style card (like Iran Mall) so it
      // sticks across tabs/reloads via the same place persistence.
      onGpsOrigin({
        placeName: t.yourLocation,
        stationId: station.id,
        distanceKm: haversineKm(latitude, longitude, station.location.lat, station.location.lng),
        lat: latitude,
        lng: longitude,
      });
      setOriginId(station.id);
      setLocating(false);
      // Upgrade the generic label to the neighborhood name when available.
      // Guarded by coords so a newer selection is never overwritten.
      const requestLang = gpsLangRef.current;
      reverseGeocode(latitude, longitude, requestLang).then((name) => {
        if (!name) return;
        onGpsOrigin(
          {
            placeName: name,
            stationId: station.id,
            distanceKm: haversineKm(latitude, longitude, station.location.lat, station.location.lng),
            lat: latitude,
            lng: longitude,
          },
          true,
        );
      });
    } catch (err) {
      setGpsError(classifyGeoError(err));
      setLocating(false);
    }
  }

  // A map can show a single selected place and its station approach,
  // same-station places, or a route whose trains are currently unavailable.
  // Do not require a full metro topology just to open the map.
  // Capture the link once before planner URL synchronization strips
  // unrelated parameters. Never save the test option on a trip or device.
  const searchParams = useSearchParams();
  const [demo] = useState(() => searchParams.get("rideTest") === "1");
  const [previewApk] = useState(() => searchParams.get("rideApk") === "1");
  const hasMapSelection = !!(originId || destId || originPlaceInfo || destPlaceInfo);
  const mapHref = buildMapHref({
    from: originId,
    to: destId,
    originPlace: originPlaceInfo
      ? { lat: originPlaceInfo.lat, lng: originPlaceInfo.lng, label: originPlaceInfo.placeName }
      : null,
    destPlace: destPlaceInfo
      ? { lat: destPlaceInfo.lat, lng: destPlaceInfo.lng, label: destPlaceInfo.placeName }
      : null,
  });

  return (
    <div className="no-scrollbar flex size-full flex-col overflow-y-auto overflow-x-hidden overscroll-contain scroll-pb-8 items-center p-4 md:p-8 lg:p-10">
      <div data-testid="route-content-column" className="mx-auto flex w-full max-w-xl flex-col gap-4 pb-8 md:max-w-2xl md:gap-5 md:pb-0">
        {demo && <RideDemo lang={lang} previewApk={previewApk} />}
        <div className="flex flex-col gap-2.5">
          <RouteFields lang={lang} originId="origin-combobox" destinationId="dest-combobox"
            origin={<StationCombobox
                id="origin-combobox"
                value={originId}
                onChange={(id) => {
                  setOriginId(id);
                  clearOriginPlace();
                }}
                onPlaceSelect={(p) => onPlaceSelect(p, true)}
                placeholder={t.origin}
                lang={lang}
                accentClass="bg-primary"
              />}
            destination={<StationCombobox
                id="dest-combobox"
                value={destId}
                onChange={(id) => {
                  setDestId(id);
                  clearDestPlace();
                }}
                onPlaceSelect={(p) => onPlaceSelect(p, false)}
                placeholder={t.destination}
                lang={lang}
                accentClass="bg-foreground"
              />}
            originAction={<button
              type="button"
              onClick={locateOrigin}
              disabled={locating}
              aria-label={t.useMyLocation}
              className="flex w-9 shrink-0 self-stretch items-center justify-center rounded-xl border border-border bg-card transition-colors hover:border-primary/30 hover:bg-accent active:bg-muted motion-reduce:transition-none disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {locating ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <LocateFixed aria-hidden="true" className="size-4" />
              )}
            </button>}
            afterOrigin={<>{originPlaceInfo && (
            <PlaceCard
              lang={lang}
              info={originPlaceInfo}
              walkingRoute={walking.access.route}
              walkingLoading={walking.access.loading}
              onClear={clearOriginPlace}
            />
          )}
          {gpsError && (
            <LocationErrorActions
              lang={lang}
              kind={gpsError}
              onRetry={locateOrigin}
            />
          )}</>}
            afterDestination={destPlaceInfo && (
            <PlaceCard
              lang={lang}
              info={destPlaceInfo}
              walkingRoute={walking.egress.route}
              walkingLoading={walking.egress.loading}
              onClear={clearDestPlace}
            />
          )}
            onSwap={swap} />
          <div ref={timeCardRef} className="mt-2 scroll-mt-4 md:mt-3">
            <TravelTimeCard
              lang={lang}
              timeMode={timeMode}
              planAtMs={planAtMs}
              nowMs={nowMs}
              expanded={timeExpanded}
              onToggle={() => setTimeExpanded((o) => !o)}
              onModeChange={handleSelectMode}
              onPlanAtMs={setPlanAtMs}
            />
          </div>
          {originPoint && destPoint && (originPlaceInfo || destPlaceInfo || walkVerdict) && (
            <WalkingRouteInfo lang={lang}
              loading={walking.direct.loading || walking.access.loading || walking.egress.loading}
              hasPath={!!(walking.direct.route || walking.access.route || walking.egress.route)}
              saved={walking.direct.saved || walking.access.saved || walking.egress.saved} />
          )}
          {hasMapSelection && (
            <GuideLink
              href={mapHref}
              className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:py-2.5 md:text-base"
            >
              <MapIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
              {t.viewOnMap}
            </GuideLink>
          )}
        </div>

        {selected ? (
          <StationDetail
            station={selected}
            lang={lang}
            onClose={() => setSelectedId(null)}
          />
        ) : null}

        {isPastTime ? (
          <PastTimeNotice lang={lang} mode={timeMode === "depart" ? "depart" : "arrive"}
            onUseNow={onUseNow} onEditTime={expandTimeCard} />
        ) : arriveView && arriveView.kind === "missed" && planAtMs !== null ? (
          <MissedDeadlineCard
            lang={lang}
            deadlineMs={planAtMs}
            earliestArrivalMs={arriveView.earliestArrivalMs}
            onEditTime={expandTimeCard}
            onRouteFromNow={onUseNow}
          />
        ) : arriveView && arriveView.kind === "no_service" ? (
          <>
            <NoServiceCard
              lang={lang}
              stationName={stationDisplayName(arriveView.route.reachableUntilStationId)}
              reachableUntil={arriveView.route.reachableUntil}
              isOrigin={arriveView.route.reachableUntilStationId === originId}
              onPlanAnotherTime={expandTimeCard}
              firstTrainAtMs={firstTrainAtMs}
              onFirstTrain={() => {
                if (firstTrainAtMs === null) return;
                setPlanAtMs(firstTrainAtMs);
                setTimeMode("depart");
              }}
            />
            {originId && (() => {
              const origin = STATION_MAP.get(originId);
              if (!origin) return null;
              return <RouteActions origin={origin} lang={lang} />;
            })()}
          </>
        ) : route && route.status === "no_service" ? (
          <>
            <NoServiceCard
              lang={lang}
              stationName={stationDisplayName(route.reachableUntilStationId)}
              boardingAction={timeMode === "now" && originId && destId && (
                <LastTrainRide key={originId + "|" + destId} from={originId} to={destId} lang={lang} nowMs={nowMs} previewApk={previewApk} />
              )}
              reachableUntil={route.reachableUntil}
              isOrigin={route.reachableUntilStationId === originId}
              onPlanAnotherTime={expandTimeCard}
              firstTrainAtMs={firstTrainAtMs}
              onFirstTrain={() => {
                if (firstTrainAtMs === null) return;
                setPlanAtMs(firstTrainAtMs);
                setTimeMode("depart");
              }}
            />
            {originId && (() => {
              const origin = STATION_MAP.get(originId);
              if (!origin) return null;
              return <RouteActions origin={origin} lang={lang} />;
            })()}
          </>
        ) : route ? (
          <>
            {walkVerdict && <WalkSuggestCard lang={lang} walkMin={walkVerdict.walkMin} distanceKm={walkVerdict.walkKm}
              approximate={!walking.direct.route || walking.accessApproximate} />}
            <RoutePanel
              previewApk={previewApk}
              route={route}
              lang={lang}
              plan={
                timeMode !== "now" && planAtMs !== null
                  ? { mode: timeMode, atMs: planAtMs }
                  : undefined
              }
              afterStats={
                <RatePromptHost
                  lang={lang}
                  routeSucceeded={
                    !!route &&
                    route.status === "complete" &&
                    !isPastTime &&
                    (!arriveView || arriveView.kind === "planned")
                  }
                  routeKey={`${originId}|${destId}|${timeMode}|${planAtMs ?? "now"}`}
                />
              }
            />
            {originId && (() => {
              const origin = STATION_MAP.get(originId);
              if (!origin) return null;
              return <RouteActions origin={origin} lang={lang} />;
            })()}
          </>
        ) : !selected ? (
          <>
            {walkVerdict?.kind === "same-station" && <WalkSuggestCard lang={lang} walkMin={walkVerdict.walkMin} distanceKm={walkVerdict.walkKm}
              approximate={!walking.direct.route} sameStation />}
            <SameStationNotice lang={lang} sameStation={!!originId && originId === destId} fromSelected={!!originId} />
          </>
        ) : null}

        {originId && destId && originId !== destId && !route && !isPastTime && (!arriveView || arriveView.kind === "generic") && (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
            {timeMode === "arrive" ? t.noJourneyBy : t.noRoute}
          </p>
        )}


      </div>
    </div>
  );
}


function PlaceCard({ lang, info, onClear, walkingRoute, walkingLoading }: {
  lang: Lang; info: PlaceInfo; onClear: () => void; walkingRoute?: WalkingRoute | null; walkingLoading?: boolean;
}) {
  const station = STATION_MAP.get(info.stationId);
  return <RoutePlaceCard lang={lang} placeName={info.placeName}
    stationName={station?.name[lang] ?? info.stationId} distanceKm={info.distanceKm}
    onClear={onClear} walkingRoute={walkingRoute} walkingLoading={walkingLoading} />;
}
