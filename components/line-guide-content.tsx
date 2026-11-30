"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Clock3, Map as MapIcon, Route, TrainFront, ArrowLeftRight, ChevronDown } from "lucide-react";
import { useMetro } from "@/app/providers";
import { getCityMeta } from "@/lib/cities";
import { STRINGS, persianDigits } from "@/lib/i18n";
import { canonicalViewPath } from "@/lib/seo-metadata";
import type { LineGuide } from "@/lib/line-seo";
import { cityDataCredit } from "@/lib/data-credit";

const linkClass = "inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary";
const actionClass = "flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card p-3 text-center text-xs font-semibold transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary";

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
    document.title = title + (fa ? " | مسیر و ایستگاه‌ها | متو" : " | Route & Stations | metto");
  }, [title, fa]);

  return <div dir={fa ? "rtl" : "ltr"} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-background text-foreground" data-testid="line-hub">
    <div className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-4 sm:py-6">
      <nav aria-label={t.lineGuideBreadcrumb} className="flex flex-wrap items-center gap-1">
        <Link className={linkClass} href={`/${guide.city}${suffix}`}>{fa ? `مترو ${city.name.fa}` : `${city.name.en} Metro`}</Link>
        <Arrow aria-hidden="true" className="size-3 text-muted-foreground" />
        <Link className={linkClass} href={canonicalViewPath(guide.city, "stations") + suffix}>{t.tabStations}</Link>
      </nav>
      <header className="overflow-hidden rounded-2xl p-5 sm:p-6" style={{ backgroundColor: guide.color, color: ink }} data-testid="line-hub-header">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">{fa ? `مترو ${city.name.fa}` : `${city.name.en} Metro`}</p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight">{title}</h1>
          </div>
          <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-current text-2xl font-extrabold">{persianDigits(guide.number, lang)}</span>
        </div>
        <div className="mt-5 space-y-3" aria-label={t.lineGuideOverview}>
          {guide.groups.map(group => <div key={group.id}>
            <div className="flex justify-between gap-3 text-xs font-semibold">
              <span className="min-w-0">{group.stations[0].name[lang]}</span>
              <span className="min-w-0 text-end">{group.stations.at(-1)!.name[lang]}</span>
            </div>
            <svg aria-hidden="true" viewBox="0 0 300 14" className="mt-2 h-4 w-full" preserveAspectRatio="none">
              <path d="M6 7 H294" stroke="currentColor" strokeWidth="1.5" />
              {group.stations.map((station, index) => <circle key={station.id} cx={6 + 288 * index / (group.stations.length - 1)} cy="7" r={index === 0 || index === group.stations.length - 1 || station.transfers.length ? 4 : 2} stroke="currentColor" strokeWidth="1.4" fill={guide.color} />)}
            </svg>
          </div>)}
        </div>
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-current pt-3 text-xs font-semibold">
          <span>{persianDigits(stations.length, lang)} {t.stops}</span>
          <span>{persianDigits(transfers, lang)} {t.lineGuideInterchanges}</span>
          {guide.groups.length > 1 && <span>{persianDigits(guide.groups.length, lang)} {t.lineGuideBranches}</span>}
        </div>
      </header>

      <nav aria-label={t.lineGuideActions} className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="line-hub-actions">
        {guide.timing && timetableStation && <a className={actionClass} href="#line-timetable"><Clock3 aria-hidden="true" className="size-5 text-muted-foreground" />{t.lineGuideTimetable}</a>}
        <a className={actionClass} href="#line-map"><MapIcon aria-hidden="true" className="size-5 text-muted-foreground" />{t.lineGuideMap}</a>
        <Link className={actionClass} href={routeHref}><Route aria-hidden="true" className="size-5 text-muted-foreground" />{t.findRoute}</Link>
        <a className={actionClass} href="#line-stations"><TrainFront aria-hidden="true" className="size-5 text-muted-foreground" />{t.tabStations}</a>
      </nav>

      {guide.timing && timetableStation ? <section id="line-timetable" aria-labelledby="line-timetable-title" className="scroll-mt-3 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-2"><Clock3 aria-hidden="true" className="size-4 text-muted-foreground" /><h2 id="line-timetable-title" className="text-base font-bold">{t.lineGuideTimetable}</h2></div>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t.lineGuideTimetableHelp}</p>
        <label htmlFor="line-timetable-station" className="mt-3 block text-xs font-semibold">{t.lineGuideSelectStation}</label>
        <div className="relative mt-1">
          <select id="line-timetable-station" value={timetableStation.id} onChange={event => setSelected(event.target.value)} className="min-h-11 w-full appearance-none rounded-lg border border-border bg-background px-3 pe-9 text-sm focus-visible:outline-2 focus-visible:outline-primary">
            {timedStations.map(station => <option key={station.id} value={station.id}>{station.name[lang]}</option>)}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-3 top-3 size-4 text-muted-foreground" />
        </div>
        <Link href={timetableStation.href! + suffix + "#station-timetable"} className="mt-3 flex min-h-11 items-center justify-between gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">{t.lineGuideOpenTimetable}<Arrow aria-hidden="true" className="size-4" /></Link>
      </section> : <p className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">{t.lineGuideNoTimes}</p>}

      <section id="line-map" aria-labelledby="line-map-title" className="scroll-mt-3 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-2"><MapIcon aria-hidden="true" className="size-4 text-muted-foreground" /><h2 id="line-map-title" className="text-base font-bold">{t.lineGuideMap}</h2></div>
        <p className="mt-1 text-sm text-muted-foreground">{t.lineGuideMapHelp}</p>
        <div className="mt-3 space-y-3">
          {guide.groups.map(group => <div key={group.id} className="rounded-lg border border-border bg-muted/20 p-3">
            <svg aria-hidden="true" viewBox="0 0 300 16" className="mb-2 h-5 w-full" preserveAspectRatio="none">
              <path d="M6 8 H294" stroke={guide.color} strokeWidth="2.5" />
              {group.stations.map((station, index) => <circle key={station.id} cx={6 + 288 * index / (group.stations.length - 1)} cy="8" r={station.transfers.length ? 4.5 : 2.5} stroke={guide.color} strokeWidth="1.7" className="fill-card" />)}
            </svg>
            <div className="flex items-center justify-between gap-3 text-xs font-semibold"><span>{group.stations[0].name[lang]}</span><span className="text-end">{group.stations.at(-1)!.name[lang]}</span></div>
          </div>)}
        </div>
        <Link href={stationMapHref(stations[0].localId)} className={linkClass + " mt-2"}>{t.lineGuideOpenCityMap}<Arrow aria-hidden="true" className="size-4" /></Link>
      </section>

      <section id="line-stations" aria-labelledby="line-stations-title" className="scroll-mt-3 space-y-3">
        <h2 id="line-stations-title" className="flex items-center gap-2 text-base font-bold"><TrainFront aria-hidden="true" className="size-4 text-muted-foreground" />{t.lineGuideStations}</h2>
        {guide.groups.map(group => <section key={group.id} className="rounded-xl border border-border bg-card p-4">
          <h3 className="text-sm font-bold">{group.stations[0].name[lang]} — {group.stations.at(-1)!.name[lang]}</h3>
          <ol className="mt-3">
            {group.stations.map((station, index) => <li key={station.id} className="relative flex items-stretch gap-2">
              <div className="relative flex w-5 shrink-0 justify-center" aria-hidden="true">
                <span className={`absolute left-1/2 w-0.5 -translate-x-1/2 ${index === 0 ? "top-6" : "top-0"} ${index === group.stations.length - 1 ? "bottom-auto h-6" : "bottom-0"}`} style={{ backgroundColor: guide.color }} />
                <span className="relative mt-5 size-3 rounded-full border-2 bg-card" style={{ borderColor: guide.color }} />
              </div>
              <div className="min-w-0 flex-1 border-b border-border/60 last:border-0">
                <Link className="flex min-h-12 items-center justify-between gap-2 rounded-md px-1 text-sm font-semibold hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary" href={station.href ? station.href + suffix : stationMapHref(station.localId)}>
                  <span>{station.name[lang]}</span><Arrow aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                </Link>
                {station.transfers.length > 0 && <div className="flex flex-wrap items-center gap-1.5 px-1 pb-2 text-xs text-muted-foreground">
                  <ArrowLeftRight aria-hidden="true" className="size-3.5" /><span>{t.interchange}</span>
                  {station.transfers.map(n => <span key={n} className="rounded-md border border-border px-1.5 py-0.5 font-medium">{t.line} {persianDigits(n, lang)}</span>)}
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
