"use client";

import { useEffect, useState } from "react";
import { ListTree, Map as MapIcon, RefreshCw, Route as RouteIcon, WifiOff } from "lucide-react";
import { useMetro } from "@/app/providers";
import { GuideLink } from "@/components/guide-link";
import { cityHref, getCityMeta, type CityId } from "@/lib/cities";
import { STRINGS, persianDigits } from "@/lib/i18n";
import { getSeoCityStation } from "@/lib/station-seo";

interface GuideContext {
  city: CityId;
  stationLocalId?: string;
  stationName?: { en: string; fa: string };
  lineNumber?: string;
}

function parseGuideContext(pathname: string): GuideContext {
  const stationMatch = /^\/([^/]+)\/stations\/([a-z0-9-]+)$/.exec(pathname);
  if (stationMatch) {
    const cityMeta = getCityMeta(stationMatch[1]);
    if (cityMeta) {
      const station = getSeoCityStation(cityMeta.slug, stationMatch[2]);
      return {
        city: cityMeta.slug,
        stationLocalId: station?.localId,
        stationName: station?.names,
      };
    }
  }
  const lineMatch = /^\/([^/]+)\/lines\/(\d+)$/.exec(pathname);
  if (lineMatch) {
    const cityMeta = getCityMeta(lineMatch[1]);
    if (cityMeta) {
      return { city: cityMeta.slug, lineNumber: lineMatch[2] };
    }
  }
  return { city: "tehran" };
}

export function OfflineGuideFallback() {
  const { lang } = useMetro();
  const isFa = lang === "fa";
  const t = STRINGS[lang];
  const [guideCtx, setGuideCtx] = useState<GuideContext>({ city: "tehran" });

  useEffect(() => {
    const ctx = parseGuideContext(window.location.pathname);
    queueMicrotask(() => setGuideCtx(ctx));
  }, []);

  const cityMeta = getCityMeta(guideCtx.city)!;
  const stationsBase = cityHref(guideCtx.city, "stations", guideCtx.city === "tehran");
  const routeBase = cityHref(guideCtx.city, "route", guideCtx.city === "tehran");
  const mapBase = cityHref(guideCtx.city, "map", guideCtx.city === "tehran");

  const stationsHref = `${stationsBase}?lang=${lang}`;
  const routeParams = new URLSearchParams({ lang });
  if (guideCtx.stationLocalId) routeParams.set("to", guideCtx.stationLocalId);
  const routeHref = `${routeBase}?${routeParams}`;

  const mapParams = new URLSearchParams({ lang });
  if (guideCtx.stationLocalId) mapParams.set("station", guideCtx.stationLocalId);
  const mapHref = `${mapBase}?${mapParams}`;

  const subjectLabel = guideCtx.stationName
    ? isFa
      ? `ایستگاه مترو ${guideCtx.stationName.fa} · ${cityMeta.name.fa}`
      : `${guideCtx.stationName.en} Metro Station · ${cityMeta.name.en}`
    : guideCtx.lineNumber
      ? isFa
        ? `خط ${persianDigits(guideCtx.lineNumber, lang)} مترو ${cityMeta.name.fa}`
        : `${cityMeta.name.en} Metro Line ${guideCtx.lineNumber}`
      : null;

  return (
    <div
      dir={isFa ? "rtl" : "ltr"}
      data-testid="offline-guide-fallback"
      className="min-h-0 flex-1 overflow-y-auto bg-background px-4 py-8 text-foreground"
    >
      <div className="mx-auto flex w-full max-w-lg flex-col gap-5 rounded-2xl border border-border bg-card p-6">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-400"
          >
            <WifiOff className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            {subjectLabel && (
              <p className="mb-1 text-xs font-semibold text-muted-foreground">
                {subjectLabel}
              </p>
            )}
            <h1 className="text-lg font-extrabold leading-snug sm:text-xl">
              {t.offlineGuideTitle}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {t.offlineGuideBody}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground transition-colors hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <RefreshCw aria-hidden="true" className="size-4 shrink-0" />
            {t.offlineGuideTryAgain}
          </button>
          <GuideLink
            href={stationsHref}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <ListTree aria-hidden="true" className="size-4 shrink-0" />
            {t.offlineGuideOpenStations}
          </GuideLink>
        </div>

        <nav
          aria-label={isFa ? "مسیریابی و نقشه" : "Route and map"}
          className="grid grid-cols-2 gap-2.5 border-t border-border pt-4"
        >
          <GuideLink
            href={routeHref}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card sm:text-sm"
          >
            <RouteIcon aria-hidden="true" className="size-4 shrink-0" />
            {t.offlineGuidePlanRoute}
          </GuideLink>
          <GuideLink
            href={mapHref}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card sm:text-sm"
          >
            <MapIcon aria-hidden="true" className="size-4 shrink-0" />
            {t.offlineGuideOpenMap}
          </GuideLink>
        </nav>
      </div>
    </div>
  );
}
