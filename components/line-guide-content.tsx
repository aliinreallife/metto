"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Clock3, Map as MapIcon, Route, TrainFront, ArrowLeftRight, ChevronDown } from "lucide-react";
import { useMetro } from "@/app/providers";
import { getCityMeta } from "@/lib/cities";
import { STRINGS, persianDigits } from "@/lib/i18n";
import { canonicalViewPath } from "@/lib/seo-metadata";
import type { LineGuide } from "@/lib/line-seo";
import { CITY_LINES } from "@/lib/city-catalog";
import { cityDataCredit } from "@/lib/data-credit";

const linkClass = "inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary";
const actionClass = "flex min-h-[76px] min-w-0 flex-col items-center justify-center gap-2 rounded-xl p-2 text-center text-xs font-semibold transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary";

function readableInk(color: string) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return "#ffffff";
  const [r, g, b] = [1, 3, 5].map(i => {
    const x = parseInt(color.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}

export function LineGuideContent({ guide }: { guide: LineGuide }) {
  const { lang } = useMetro();
  const fa = lang === "fa";
  const t = STRINGS[lang];
  const city = getCityMeta(guide.city)!;
  const title = fa ? `خط ${persianDigits(guide.number, lang)} مترو ${city.name.fa}` : `${city.name.en} Metro Line ${guide.number}`;
  const suffix = fa ? "" : "?lang=en";
  const stations = [...new Map(guide.groups.flatMap(group => group.stations).map(station => [station.id, station])).values()];
  const transfers = stations.filter(station => station.transfers.length > 0).length;
  const timedStations = stations.filter(station => station.href !== null);
  const [selected, setSelected] = useState("");
  const timetableStation = timedStations.find(station => station.id === selected) ?? timedStations[0];
  const credit = cityDataCredit(guide.city);
  const ink = readableInk(guide.color);
  const Arrow = fa ? ArrowLeft : ArrowRight;
  const mapPath = canonicalViewPath(guide.city, "map");
  const stationMapHref = (id: string) => mapPath + "?" + new URLSearchParams({ station: id, lang });
  const routeHref = canonicalViewPath(guide.city, "route") + suffix;

  useEffect(() => {
    // Next can apply streamed metadata after hydration. Keep the localized
    // title in sync only while this exact line page is active.
    const expected = title + (fa ? " | مسیر و ایستگاه‌ها | متو" : " | Route & Stations | metto");
    const sync = () => {
      if (window.location.pathname === `/${guide.city}/lines/${guide.number}` && document.title !== expected) document.title = expected;
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [title, fa, guide.city, guide.number]);

  return <div dir={fa ? "rtl" : "ltr"} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-background text-foreground" data-testid="line-hub">
    <div className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-4 sm:py-6">
      <nav aria-label={t.lineGuideBreadcrumb} className="flex flex-wrap items-center gap-1">
        <Link className={linkClass} href={`/${guide.city}${suffix}`}>{fa ? `مترو ${city.name.fa}` : `${city.name.en} Metro`}</Link>
        <Arrow aria-hidden="true" className="size-3 text-muted-foreground" />
        <Link className={linkClass} href={canonicalViewPath(guide.city, "stations") + suffix}>{t.tabStations}</Link>
      </nav>
      <header className="overflow-hidden rounded-2xl border border-border bg-card" data-testid="line-hub-header">
        <div className="relative overflow-hidden px-5 py-6 sm:px-6" style={{ backgroundColor: guide.color, color: ink }}>
          <div aria-hidden="true" className="pointer-events-none absolute -end-12 -top-12 size-48 rounded-full border-[24px] border-current opacity-[0.07]" />
          <div className="relative flex items-center gap-4">
            <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl border-2 border-current text-4xl font-extrabold tabular-nums" aria-hidden="true">{persianDigits(guide.number, lang)}</div>
            <div className="min-w-0">
              <p className="text-xs font-semibold">{fa ? `شبکه مترو ${city.name.fa}` : `${city.name.en} metro network`}</p>
              <h1 className="mt-1 text-xl font-extrabold leading-relaxed sm:text-2xl">{title}</h1>
            </div>
          </div>
        </div>
        <div className={`grid divide-x divide-border rtl:divide-x-reverse ${guide.groups.length > 1 ? "grid-cols-3" : "grid-cols-2"}`}>
          <div className="px-2 py-4 text-center">
            <strong className="block text-xl font-extrabold tabular-nums">{persianDigits(stations.length, lang)}</strong>
            <span className="mt-1 block text-xs text-muted-foreground">{t.stops}</span>
          </div>
          <div className="px-2 py-4 text-center">
            <strong className="block text-xl font-extrabold tabular-nums">{persianDigits(transfers, lang)}</strong>
            <span className="mt-1 block text-xs text-muted-foreground">{t.lineGuideInterchanges}</span>
          </div>
          {guide.groups.length > 1 && <div className="px-2 py-4 text-center">
            <strong className="block text-xl font-extrabold tabular-nums">{persianDigits(guide.groups.length, lang)}</strong>
            <span className="mt-1 block text-xs text-muted-foreground">{t.lineGuideBranches}</span>
          </div>}
        </div>
      </header>

      <nav aria-label={t.lineGuideActions} className={`grid gap-1 rounded-2xl border border-border bg-card p-1.5 ${guide.timing && timetableStation ? "grid-cols-4" : "grid-cols-3"}`} data-testid="line-hub-actions">
        {guide.timing && timetableStation && <a className={actionClass} href="#line-timetable"><Clock3 aria-hidden="true" className="size-5" />{t.lineGuideTimetable}</a>}
        <Link className={actionClass} href={stationMapHref(stations[0].localId)}><MapIcon aria-hidden="true" className="size-5" />{t.tabMap}</Link>
        <Link className={actionClass + " bg-primary text-primary-foreground hover:bg-primary/90"} href={routeHref}><Route aria-hidden="true" className="size-5" />{t.findRoute}</Link>
        <a className={actionClass} href="#line-stations"><TrainFront aria-hidden="true" className="size-5" />{t.tabStations}</a>
      </nav>

      {guide.timing && timetableStation ? <section id="line-timetable" aria-labelledby="line-timetable-title" className="scroll-mt-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2"><Clock3 aria-hidden="true" className="size-4 text-muted-foreground" /><h2 id="line-timetable-title" className="text-base font-bold">{t.lineGuideTimetable}</h2></div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t.lineGuideTimetableHelp}</p>
        <label htmlFor="line-timetable-station" className="mt-3 block text-xs font-semibold">{t.lineGuideSelectStation}</label>
        <div className="relative mt-1">
          <select id="line-timetable-station" value={timetableStation.id} onChange={event => setSelected(event.target.value)} className="min-h-11 w-full appearance-none rounded-lg border border-border bg-background px-3 pe-9 text-sm focus-visible:outline-2 focus-visible:outline-primary">
            {timedStations.map(station => <option key={station.id} value={station.id}>{station.name[lang]}</option>)}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-3 top-3 size-4 text-muted-foreground" />
        </div>
        <Link href={timetableStation.href! + suffix + "#station-timetable"} className="mt-3 flex min-h-11 items-center justify-between gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">{t.lineGuideOpenTimetable}<Arrow aria-hidden="true" className="size-4" /></Link>
      </section> : <p className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">{t.lineGuideNoTimes}</p>}

      <section id="line-stations" aria-labelledby="line-stations-title" className="scroll-mt-3 overflow-hidden rounded-2xl border border-border bg-card" data-testid="line-station-timeline">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-4">
          <h2 id="line-stations-title" className="flex items-center gap-2 text-base font-extrabold"><TrainFront aria-hidden="true" className="size-5 text-muted-foreground" />{t.lineGuideStations}</h2>
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold tabular-nums">{persianDigits(stations.length, lang)}</span>
        </div>
        {guide.groups.map(group => <section key={group.id} className="border-b border-border px-4 py-3 last:border-0">
          {guide.groups.length > 1 && <h3 className="mb-2 rounded-lg bg-muted px-3 py-2 text-xs font-bold">{group.stations[0].name[lang]} — {group.stations.at(-1)!.name[lang]}</h3>}
          <ol>
            {group.stations.map((station, index) => <li key={station.id} className="group relative flex items-stretch gap-3">
              <div className="relative flex w-6 shrink-0 justify-center" aria-hidden="true">
                <span className={`absolute left-1/2 w-[3px] -translate-x-1/2 ${index === 0 ? "top-6" : "top-0"} ${index === group.stations.length - 1 ? "bottom-auto h-6" : "bottom-0"}`} style={{ backgroundColor: guide.color }} />
                <span className={`relative mt-[19px] size-3.5 rounded-full border-[3px] bg-card ${station.transfers.length ? "ring-2 ring-border ring-offset-2 ring-offset-card" : ""}`} style={{ borderColor: guide.color }} />
              </div>
              <div className="min-w-0 flex-1 border-b border-border/60 group-last:border-0">
                <Link className="flex min-h-[52px] items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary" href={station.href ? station.href + suffix : stationMapHref(station.localId)}>
                  <span>{station.name[lang]}</span><Arrow aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                </Link>
                {station.transfers.length > 0 && <div className="flex flex-wrap items-center gap-1.5 px-1 pb-2 text-xs text-muted-foreground">
                  <ArrowLeftRight aria-hidden="true" className="size-3.5" /><span>{t.interchange}</span>
                  {station.transfers.map(n => {
                    const transferLine = CITY_LINES.find(l => l.id === `${guide.city}:line:${n}`);
                    const color = transferLine?.color;
                    return <span key={n} className="rounded-md px-2 py-0.5 font-bold" style={color ? { backgroundColor: color, color: readableInk(color) } : undefined}>{t.line} {persianDigits(n, lang)}</span>;
                  })}
                </div>}
              </div>
            </li>)}
          </ol>
        </section>)}
      </section>
      <p className="text-xs leading-relaxed text-muted-foreground">{t.lineGuideSourceNote} <a className="underline focus-visible:outline-2 focus-visible:outline-primary" href={credit.url}>{credit.name}</a></p>
    </div>
  </div>;
}
