"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  TrainFront,
  Globe,
  Route as RouteIcon,
  ListTree,
  LocateFixed,
  Map as MapIcon,
  ExternalLink,
  Database,
} from "lucide-react";
import { InstallNavButton } from "@/components/install-nav-button";
import { OfflineStatus } from "@/components/offline-status";
import { useMetro } from "./providers";
import { cityDataCredit } from "@/lib/data-credit";
import { STRINGS } from "@/lib/i18n";
import { buildStatefulTabHref } from "@/lib/tab-href";
import { applyTimeParams, parseTimeModeParams } from "@/lib/route-planning";
import { noteRatingQaNavigation } from "@/lib/rating-qa";
import {
  isPrecachedTabUrl,
  shouldInterceptOfflineNav,
  useConnectivity,
  type ConnectivityState,
} from "@/lib/offline/use-connectivity";
import { cn } from "@/lib/utils";
import { navigateLocalFirst } from "@/lib/offline/guide-navigation";
import { CitySwitcher } from "@/components/city-switcher";
import { cityFromPath, cityHref, viewFromPath, getCityMeta } from "@/lib/cities";

const NAV_ITEMS = [
  { href: "/route", labelKey: "tabRoute" as const, icon: RouteIcon },
  { href: "/stations", labelKey: "tabStations" as const, icon: ListTree },
  { href: "/nearby", labelKey: "tabNearby" as const, icon: LocateFixed },
  { href: "/map", labelKey: "tabMap" as const, icon: MapIcon },
] as const;

/** Use the active worker's installed documents before any server navigation,
 * even on a slow connection which still reports online. Uncached online
 * pages retain Next navigation. Modifier clicks stay native. */
export function TabLink({
  href,
  className,
  ariaCurrent,
  ariaLabel,
  children,
}: {
  href: string;
  connectivity: ConnectivityState;
  className?: string;
  ariaCurrent?: "page";
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <Link
      href={href}
      prefetch={false}
      className={className}
      aria-current={ariaCurrent}
      aria-label={ariaLabel}
      onClick={(e) => {
        if (e.defaultPrevented) return;
        if (
          !shouldInterceptOfflineNav({
            button: e.button,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            shiftKey: e.shiftKey,
            altKey: e.altKey,
            target: (e.currentTarget as HTMLAnchorElement).target,
          })
        ) {
          return;
        }
        if (!isPrecachedTabUrl(href)) return;
        e.preventDefault();
        navigateLocalFirst(href, target => router.push(target));
      }}
    >
      {children}
    </Link>
  );
}

/** Secondary same-origin footer destinations do not need speculative RSC
 * prefetch. Use a full-document navigation for plain clicks so hydration or
 * router recovery cannot swallow the transition; modifier clicks stay native. */
function FooterLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      className={className}
      onClick={(e) => {
        if (
          e.button !== 0 ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          e.altKey ||
          e.currentTarget.target === "_blank"
        ) {
          return;
        }
        e.preventDefault();
        window.location.assign(e.currentTarget.href);
      }}
    >
      {children}
    </Link>
  );
}

export function AppNav() {
  const searchParams = useSearchParams();
  return <AppNavContent searchParams={searchParams} />;
}

// Static prerender must expose the same visible navigation as hydration.
// The fallback deliberately uses bare canonical links rather than stale trip state.
export function AppNavFallback() {
  return <AppNavContent searchParams={null} />;
}

function AppNavContent({ searchParams }: { searchParams: URLSearchParams | null }) {
  const { lang, setLang, originId, destId, originPlace, destPlace } = useMetro();
  const pathname = usePathname();
  const t = STRINGS[lang];
  // One shared subscription for every tab link below.
  const { state: connectivity } = useConnectivity();

  const currentPath = pathname === "/" ? "/" : pathname;
  const city = cityFromPath(currentPath);
  const currentView = viewFromPath(currentPath);
  const isMainTab = currentView === "route" && city !== "all";

  const hasLiveSearchParams = searchParams !== null;
  const footerRef = useRef<HTMLElement>(null);

  // Keep <main>'s bottom padding synced to the actual rendered height (and
  // edge-to-edge bottom occlusion) of the fixed mobile footer — including the
  // /route credits strip, safe-area insets, and Android TWA nav-bar offsets.
  useEffect(() => {
    const root = document.documentElement;
    const syncFooterClearance = () => {
      const footer = footerRef.current;
      if (!footer) {
        root.style.removeProperty("--app-bottom-inset");
        return;
      }
      const rect = footer.getBoundingClientRect();
      if (rect.height <= 0) {
        root.style.removeProperty("--app-bottom-inset");
        return;
      }
      const vv = window.visualViewport;
      const zoomed = vv ? vv.scale > 1.01 : false;
      const containerBottom = Math.max(
        document.documentElement.clientHeight,
        document.body.getBoundingClientRect().bottom,
      );
      const occludedBottom =
        !zoomed && rect.top > 0 && containerBottom > rect.top
          ? Math.ceil(containerBottom - rect.top)
          : Math.ceil(rect.height);
      const rawClearance = Math.max(Math.ceil(rect.height), occludedBottom);
      const clearance =
        containerBottom > 0
          ? Math.min(rawClearance, Math.floor(containerBottom * 0.45))
          : rawClearance;
      root.style.setProperty("--app-bottom-inset", `${clearance}px`);
    };

    syncFooterClearance();
    const observer =
      typeof ResizeObserver !== "undefined" && footerRef.current
        ? new ResizeObserver(syncFooterClearance)
        : null;
    if (observer && footerRef.current) observer.observe(footerRef.current);
    window.addEventListener("resize", syncFooterClearance);
    window.visualViewport?.addEventListener("resize", syncFooterClearance);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", syncFooterClearance);
      window.visualViewport?.removeEventListener("resize", syncFooterClearance);
      root.style.removeProperty("--app-bottom-inset");
    };
  }, [isMainTab]);

  // Hidden QA sequence for the installed app. Session-only and harmless if
  // storage is unavailable; no UI or persistent rating state is touched here.
  useEffect(() => {
    if (hasLiveSearchParams) noteRatingQaNavigation(currentPath);
  }, [currentPath, hasLiveSearchParams]);

  function getHref(base: string) {
    const view = viewFromPath(base);
    // Tehran has canonical root tabs (/route, /map, /stations, /nearby).
    // From station guides and /tehran/* aliases link consistently to those
    // originals; keep all other cities on their own city-specific paths.
    const destination = cityHref(city, view, city === "tehran" || !getCityMeta(currentPath.split("/")[1]));
    if (searchParams === null) return destination;
    if (city !== "tehran") {
      const params = new URLSearchParams({ lang });
      for (const key of ["from", "to"]) {
        const id = searchParams.get(key);
        if (id && (city === "all" ? !!getCityMeta(id.split(":")[0]) && id.includes(":station:") : id.startsWith(`${city}:station:`))) params.set(key, id);
      }
      for (const key of ["op", "dp"]) {
        const pin = searchParams.get(key);
        if (pin) params.set(key, pin);
      }
      // Timetable cities preserve Tehran\'s complete time-plan state on all tabs.
      // Release status must not affect the planner UI.
      if (city !== "all" && getCityMeta(city)?.timing) {
        const plan = parseTimeModeParams(new URLSearchParams(searchParams.toString()));
        applyTimeParams(params, plan.mode, plan.at);
      }
      return `${destination}?${params}`;
    }
    // Preserve route selections, place pins, and the validated advanced-time
    // plan on every tab. This also keeps state through the offline fallback,
    // which performs a full-document navigation using this exact href.
    return buildStatefulTabHref(
      destination,
      {
        from: originId,
        to: destId,
        originPlace,
        destPlace,
      },
      searchParams,
    );
  }

  function toggleLang() {
    const next = lang === "en" ? "fa" : "en";
    setLang(next);
  }

  return (
    <>
      <header className="z-20 flex items-center justify-between gap-3 border-b border-border bg-card/80 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] backdrop-blur md:px-6 md:py-4">
        <div className="flex min-w-0 items-center gap-2.5 md:gap-3">
        <TabLink href={getHref("/route")} connectivity={connectivity} ariaLabel={t.appTitle} className="flex shrink-0 items-center">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground md:size-10">
            <TrainFront className="size-5 md:size-6" />
          </span>
        </TabLink>
          <div className="min-w-0 leading-tight">
            {/* Metto is the app brand, not the page title. Every tab
                already has its own descriptive H1 in the content. */}
            <span className="text-base font-bold md:text-lg">{t.appTitle}</span>
            <CitySwitcher compact />
          </div>
        </div>

        {/* desktop tabs */}
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV_ITEMS.map((item) => {
            const href = getHref(item.href);
            const active = currentView === viewFromPath(item.href);
            return (
              <TabLink
                key={item.href}
                href={href}
                connectivity={connectivity}
                ariaCurrent={active ? "page" : undefined}
                className={cn(
                  "flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors touch-manipulation active:scale-[0.98] md:gap-2 md:px-4 md:py-2.5 md:text-base",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent",
                )}
              >
                <item.icon className="size-5" />
                {t[item.labelKey]}
              </TabLink>
            );
          })}
        </nav>

        <div className="flex items-center gap-1 md:gap-3">
          <InstallNavButton
            label={t.install}
            lang={lang}
            closeLabel={t.close}
          />
          <button
            type="button"
            onClick={toggleLang}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-2 text-sm font-medium transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:px-3 md:py-2.5 md:text-base"
            aria-label={
              lang === "en"
                ? "فارسی — Toggle language"
                : "EN — تغییر زبان"
            }
          >
            <Globe className="size-4 shrink-0 md:size-5" />
            <span className="translate-y-[2px] leading-none">{lang === "en" ? "فارسی" : "EN"}</span>
          </button>
        </div>
      </header>

      {/* Readiness currently certifies Tehran timetable/holiday data only. */}
      {city === "tehran" && <OfflineStatus lang={lang} />}

      {/* mobile bottom tab bar - fixed to viewport bottom; credits sit
          directly on top with zero gap, main tab only. Single line, no
          wrap: contributor names truncate on narrow screens. */}
      <footer ref={footerRef} className="fixed bottom-0 inset-x-0 z-20 flex flex-col border-t border-border bg-card md:hidden">
        {isMainTab && (
        <div className="flex flex-nowrap items-center justify-start gap-x-3 overflow-hidden px-4 py-1.5">
          <a
            href="https://github.com/aliinreallife/metto"
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 items-center gap-1 whitespace-nowrap text-[10px] transition-colors hover:text-foreground"
          >
            <ExternalLink className="size-3 shrink-0 text-primary" />
            <span className="shrink-0 text-muted-foreground">{t.builtBy}</span>
            <span className="truncate font-semibold text-foreground">aliinreallife</span>
            <span className="sr-only"> ({t.opensInNewTab})</span>
          </a>
          <a
            href={cityDataCredit(city).url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 items-center gap-1 whitespace-nowrap text-[10px] transition-colors hover:text-foreground"
          >
            <Database className="size-3 shrink-0 text-primary" />
            <span className="shrink-0 text-muted-foreground">{t.dataBy}</span>
            <span className="truncate font-semibold text-foreground">
              {cityDataCredit(city).name}
            </span>
            <span className="sr-only"> ({t.opensInNewTab})</span>
          </a>
          <FooterLink
            href="/#donate"
            className="shrink-0 whitespace-nowrap text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {t.supportLink}
          </FooterLink>
          <FooterLink href="/privacy" className="shrink-0 whitespace-nowrap text-[10px] font-medium text-muted-foreground hover:text-foreground underline-offset-2 hover:underline">{t.privacyLink}</FooterLink>
        </div>
        )}
        <nav className={cn("grid grid-cols-4 pb-[env(safe-area-inset-bottom)]", isMainTab && "border-t border-border")}>
          {NAV_ITEMS.map((item) => {
            const href = getHref(item.href);
            const active = currentView === viewFromPath(item.href);
            return (
              <TabLink
                key={item.href}
                href={href}
                connectivity={connectivity}
                className={cn(
                  "flex min-h-[56px] flex-col items-center justify-center gap-1 py-2.5 text-xs font-medium transition-colors touch-manipulation active:scale-[0.97] active:bg-accent/60",
                  active ? "text-primary" : "text-muted-foreground",
                )}
                ariaCurrent={active ? "page" : undefined}
              >
                <item.icon className="size-5" />
                {t[item.labelKey]}
              </TabLink>
            );
          })}
        </nav>
      </footer>
    </>
  );
}
