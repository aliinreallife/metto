"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { LINE_COLORS } from "@/lib/metro/lines";
import { getAllStations } from "@/lib/metro/selectors";
import { getStation, getStationLines, getOperationalStationLines } from "@/lib/metro/selectors";
import { stationSeoPath } from "@/lib/station-seo";
import type { MetroStation } from "@/lib/metro/types";
import { orderLineStations } from "@/lib/route";
import { STRINGS, persianDigits, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { StationCard } from "@/components/station-card";
import { NetworkLineGrid } from "@/components/network-line-grid";
import type { NetworkLineSummary } from "@/lib/line-seo";
import { StationTimesheet } from "@/components/station-timesheet";
import { StationDetail } from "@/components/station-detail";
import { useConnectivity } from "@/lib/offline/use-connectivity";

const STATION_BATCH = 24;

const LINE_NUMBERS = Object.keys(LINE_COLORS)
  .map(Number)
  .sort((a, b) => a - b);

type Props = {
  lang: Lang;
  networkLines: NetworkLineSummary[];
  onSetDest: (id: string) => void;
};

export function StationsTab({ lang, networkLines, onSetDest }: Props) {
  const t = STRINGS[lang];
  const isFa = lang === "fa";
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(STATION_BATCH);
  const moreRef = useRef<HTMLDivElement>(null);
  const [lineFilter, setLineFilter] = useState<number | null>(null);
  const [branchIndex, setBranchIndex] = useState(0);
  const [timetableStation, setTimetableStation] = useState<MetroStation | null>(null);
  const [detailStation, setDetailStation] = useState<MetroStation | null>(null);
  const { state: connectivity } = useConnectivity();
  const dialogRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  // Backdrop click closes the sheet; Escape covers keyboard users.
  // Focus trap (#43): while open, Tab cycles inside the dialog and focus
  // returns to the opener on close. No visual change for mouse users.
  useEffect(() => {
    if (!timetableStation && !detailStation) return;
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTimetableStation(null);
        setDetailStation(null);
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    // Move focus into the dialog on open (first control, else the panel).
    requestAnimationFrame(() => {
      const first = dialogRef.current?.querySelector<HTMLElement>("button:not([disabled])");
      (first ?? dialogRef.current)?.focus();
    });
    return () => {
      window.removeEventListener("keydown", onKey);
      prevFocusRef.current?.focus();
    };
  }, [timetableStation, detailStation]);

  const lineOrder = useMemo(
    () => (lineFilter !== null ? orderLineStations(lineFilter) : null),
    [lineFilter],
  );
  const isForked = (lineOrder?.chains.length ?? 0) > 1;

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = getAllStations().filter((s) => {
      if (lineFilter !== null && !getStationLines(s.id).includes(lineFilter)) return false;
      if (!q) return true;
      return s.name.en.toLowerCase().includes(q) || s.name.fa.includes(query.trim());
    });

    if (lineFilter === null) {
      return filtered.sort((a, b) =>
        isFa ? a.name.fa.localeCompare(b.name.fa, "fa") : a.name.en.localeCompare(b.name.en),
      );
    }

    const chain = isForked
      ? (lineOrder?.chains[branchIndex] ?? [])
      : (lineOrder?.chains[0] ?? []);
    const orderMap = new Map<string, number>();
    chain.forEach((id, idx) => orderMap.set(id, idx));
    return filtered.sort((a, b) => {
      const oa = orderMap.get(a.id);
      const ob = orderMap.get(b.id);
      if (oa !== undefined && ob !== undefined) return oa - ob;
      if (oa !== undefined) return -1;
      if (ob !== undefined) return 1;
      return isFa ? a.name.fa.localeCompare(b.name.fa, "fa") : a.name.en.localeCompare(b.name.en);
    });
  }, [query, lineFilter, isFa, branchIndex, isForked, lineOrder]);

  // Render a small initial batch instead of hydrating the entire city.
  // Searches/line filters always operate on the full data, not the batch.
  const limited = !query.trim() && lineFilter === null;
  const visibleResults = limited ? results.slice(0, visibleCount) : results;
  const hasMore = limited && visibleResults.length < results.length;
  useEffect(() => {
    const node = moreRef.current;
    if (!node || !hasMore || typeof IntersectionObserver === "undefined") return;
    // The scroll viewport is nested under a fixed-height app shell.
    // Margin on the window does not expand this ancestor's clipping area.
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisibleCount(count => count + STATION_BATCH);
      }
    }, { root: node.closest("[data-station-scroll]"), rootMargin: "400px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, visibleCount]);

  return (
    <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-4 overflow-x-hidden px-3 py-4 sm:px-6 lg:py-6">
      <h1 className="text-xl font-extrabold sm:text-2xl">{isFa ? "ایستگاه‌های مترو تهران" : "Tehran metro stations"}</h1>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.searchStations}
          aria-label={t.searchStations}
          className="ios-no-zoom-input w-full rounded-xl border border-border bg-card py-3 ps-9 pe-3 text-sm outline-none ring-primary/30 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        />
      </div>

      {!query.trim() && lineFilter === null && <NetworkLineGrid lines={networkLines} lang={lang} offline={connectivity === "offline"}
        onOfflineLine={number => { setLineFilter(Number(number)); setBranchIndex(0); }} />}

      <div className="border-t border-border pt-4">
        <h2 className="mb-3 text-base font-extrabold sm:text-lg">{t.networkAllStations}</h2>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t.filterLine}
        </p>
        <div className="flex flex-wrap gap-2">
          <FilterChip
            active={lineFilter === null}
            onClick={() => { setLineFilter(null); setBranchIndex(0); }}
          >
            {t.all}
          </FilterChip>
          {LINE_NUMBERS.map((l) => (
            <FilterChip
              key={l}
              active={lineFilter === l}
              onClick={() => { setLineFilter(l); setBranchIndex(0); }}
              dot={LINE_COLORS[l]}
            >
              {t.line} {persianDigits(l, lang)}
            </FilterChip>
          ))}
        </div>
      </div>

      {isForked && lineOrder && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t.towards}
          </p>
          <div className="flex flex-wrap gap-2">
            {lineOrder.terminals.map((termId, i) => {
              const s = getStation(termId);
              const label = s ? (isFa ? s.name.fa : s.name.en) : termId;
              return (
                <FilterChip
                  key={i}
                  active={branchIndex === i}
                  onClick={() => setBranchIndex(i)}
                >
                  {isFa ? "تا " : "To "}{label}
                </FilterChip>
              );
            })}
          </div>
        </div>
      )}

      <p className="text-xs text-muted-foreground" aria-live="polite">
        {persianDigits(results.length, lang)} {isFa ? "ایستگاه" : "stations"}
      </p>

      <ul className="no-scrollbar grid grid-cols-1 gap-3 overflow-x-hidden pb-2 lg:grid-cols-2">
        {results.length === 0 && (
          <li className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground lg:col-span-2">
            {t.noResults}
          </li>
        )}
        {visibleResults.map((s) => (
          <li key={s.id}>
            <StationCard
              station={s}
              equalHeight
              lang={lang}
              onSetDest={() => onSetDest(s.id)}
              detailHref={s.status === "operational" && getOperationalStationLines(s.id).length > 0 ? stationSeoPath(s.id) : undefined}
              detailIsOffline={connectivity === "offline"}
              detailOfflineFallback={() => setDetailStation(s)}
              onShowTimetable={s.status === "operational" && getOperationalStationLines(s.id).length > 0 ? () => setTimetableStation(s) : undefined}
            />
          </li>
        ))}
      </ul>
      {hasMore && (
        <div ref={moreRef} className="flex justify-center">
          <button type="button" onClick={() => setVisibleCount(count => count + STATION_BATCH)}
            className="min-h-11 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary">
            {t.loadMoreStations}
          </button>
        </div>
      )}
      {/* No-JS readers and crawlers can still reach the complete directory
          without requiring scrolling, hydration or a remote API. */}
      <noscript>
        <ul className="grid gap-2 text-sm">
          {results.slice(STATION_BATCH).filter(station =>
            station.status === "operational" && getOperationalStationLines(station.id).length > 0
          ).map(station => (
            <li key={station.id}>
              <a className="underline" href={stationSeoPath(station.id)}>{station.name[lang]}</a>
            </li>
          ))}
        </ul>
      </noscript>

      {detailStation && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 md:items-center"
          onClick={() => setDetailStation(null)}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={isFa ? detailStation.name.fa : detailStation.name.en}
            tabIndex={-1}
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto outline-none"
            onClick={(event) => event.stopPropagation()}
          >
            <StationDetail station={detailStation} lang={lang} onClose={() => setDetailStation(null)} />
          </div>
        </div>
      )}

      {timetableStation && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 md:items-center"
          onClick={() => setTimetableStation(null)}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={isFa ? timetableStation.name.fa : timetableStation.name.en}
            tabIndex={-1}
            className="max-h-[85vh] w-full max-w-lg overflow-hidden outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <StationTimesheet
              station={timetableStation}
              lang={lang}
              onClose={() => setTimetableStation(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function FilterChip({
  active,
  onClick,
  dot,
  children,
}: {
  active: boolean;
  onClick: () => void;
  dot?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card hover:bg-accent",
      )}
    >
      {dot && (
        <span
          className="size-2.5 rounded-full"
          style={{ backgroundColor: dot }}
        />
      )}
      {children}
    </button>
  );
}
