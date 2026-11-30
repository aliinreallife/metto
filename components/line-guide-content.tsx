"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Clock3, TrainFront, ArrowLeftRight, ChevronDown } from "lucide-react";
import { useMetro } from "@/app/providers";
import { getCityMeta } from "@/lib/cities";
import { STRINGS, persianDigits } from "@/lib/i18n";
import { canonicalViewPath } from "@/lib/seo-metadata";
import type { LineGuide } from "@/lib/line-seo";
import { CITY_LINES } from "@/lib/city-catalog";
import { cityDataCredit } from "@/lib/data-credit";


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
    <div className="mx-auto w-full max-w-6xl px-3 pb-8 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8" data-testid="line-hub-layout">
      <header className="relative overflow-hidden rounded-2xl border border-border bg-card" data-testid="line-hub-header">
        <div aria-hidden="true" className="absolute inset-y-0 start-0 w-1.5" style={{ backgroundColor: guide.color }} />
        <div className="flex flex-col gap-5 p-4 ps-6 sm:p-6 sm:ps-8 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl text-3xl font-extrabold tabular-nums sm:size-[72px] sm:text-4xl" style={{ backgroundColor: guide.color, color: ink }} aria-hidden="true">{persianDigits(guide.number, lang)}</div>
            <div className="min-w-0">
              <Link href={`/${guide.city}${suffix}`} className="inline-flex min-h-8 items-center text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary">{fa ? `شبکه مترو ${city.name.fa}` : `${city.name.en} metro network`}</Link>
              <h1 className="text-xl font-extrabold leading-snug sm:text-3xl">{title}</h1>
            </div>
          </div>
          <dl className={`grid min-w-0 divide-x divide-border border-t border-border pt-4 rtl:divide-x-reverse lg:min-w-[300px] lg:border-t-0 lg:pt-0 ${guide.groups.length > 1 ? "grid-cols-3" : "grid-cols-2"}`}>
            <div className="px-2 text-center">
              <dt className="text-xs text-muted-foreground">{t.stops}</dt>
              <dd className="mt-1 text-2xl font-extrabold tabular-nums">{persianDigits(stations.length, lang)}</dd>
            </div>
            <div className="px-2 text-center">
              <dt className="text-xs text-muted-foreground">{t.lineGuideInterchanges}</dt>
              <dd className="mt-1 text-2xl font-extrabold tabular-nums">{persianDigits(transfers, lang)}</dd>
            </div>
            {guide.groups.length > 1 && <div className="px-2 text-center">
              <dt className="text-xs text-muted-foreground">{t.lineGuideBranches}</dt>
              <dd className="mt-1 text-2xl font-extrabold tabular-nums">{persianDigits(guide.groups.length, lang)}</dd>
            </div>}
          </dl>
        </div>
      </header>
      <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.58fr)] lg:items-start lg:gap-6" data-testid="line-hub-columns">
        <aside className="min-w-0 lg:col-start-2 lg:row-start-1 lg:sticky lg:top-4" aria-label={t.lineGuideTimetable} data-testid="line-hub-service">
      {guide.timing && timetableStation ? <section id="line-timetable" aria-labelledby="line-timetable-title" className="scroll-mt-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-xl bg-muted"><Clock3 aria-hidden="true" className="size-5" /></span><h2 id="line-timetable-title" className="text-base font-extrabold">{t.lineGuideTimetable}</h2></div>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t.lineGuideTimetableHelp}</p>
        <label htmlFor="line-timetable-station" className="mt-3 block text-xs font-semibold">{t.lineGuideSelectStation}</label>
        <div className="relative mt-1">
          <select id="line-timetable-station" value={timetableStation.id} onChange={event => setSelected(event.target.value)} className="min-h-11 w-full appearance-none rounded-lg border border-border bg-background px-3 pe-9 text-sm focus-visible:outline-2 focus-visible:outline-primary">
            {timedStations.map(station => <option key={station.id} value={station.id}>{station.name[lang]}</option>)}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-3 top-3 size-4 text-muted-foreground" />
        </div>
        <Link href={timetableStation.href! + suffix + "#station-timetable"} className="mt-3 flex min-h-12 items-center justify-between gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">{t.lineGuideOpenTimetable}<Arrow aria-hidden="true" className="size-4" /></Link>
      </section> : <p className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">{t.lineGuideNoTimes}</p>}

        </aside>
      <section id="line-stations" aria-labelledby="line-stations-title" className="min-w-0 scroll-mt-3 overflow-hidden rounded-2xl border border-border bg-card lg:col-start-1 lg:row-start-1" data-testid="line-station-timeline">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <h2 id="line-stations-title" className="flex items-center gap-2 text-base font-extrabold"><TrainFront aria-hidden="true" className="size-5 text-muted-foreground" />{t.lineGuideStations}</h2>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="size-2.5 rounded-full border-2 ring-1 ring-border ring-offset-2 ring-offset-card" style={{ borderColor: guide.color }} />{t.lineGuideInterchanges}</span>
        </div>
        {guide.groups.map(group => <section key={group.id} className="border-b border-border px-4 py-2 last:border-0 sm:px-6 sm:py-3">
          {guide.groups.length > 1 && <h3 className="mb-2 rounded-lg bg-muted px-3 py-2 text-xs font-bold">{group.stations[0].name[lang]} — {group.stations.at(-1)!.name[lang]}</h3>}
          <ol>
            {group.stations.map((station, index) => <li key={station.id} className="group relative flex items-stretch gap-2 sm:gap-4">
              <div className="relative flex w-6 shrink-0 justify-center" aria-hidden="true">
                <span className={`absolute left-1/2 w-[3px] -translate-x-1/2 ${index === 0 ? "top-6" : "top-0"} ${index === group.stations.length - 1 ? "bottom-auto h-6" : "bottom-0"}`} style={{ backgroundColor: guide.color }} />
                <span className={`relative mt-[19px] size-3.5 rounded-full border-[3px] bg-card ${station.transfers.length ? "ring-2 ring-border ring-offset-2 ring-offset-card" : ""}`} style={{ borderColor: guide.color }} />
              </div>
              <div className="min-w-0 flex-1 border-b border-border/60 group-last:border-0">
                <Link className="flex min-h-[52px] items-center justify-between gap-2 rounded-lg px-2 py-2 text-sm font-semibold transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary" href={station.href ? station.href + suffix : stationMapHref(station.localId)}>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="leading-relaxed">{station.name[lang]}</span>
                    {station.transfers.length > 0 && <span className="inline-flex flex-wrap items-center gap-1" aria-label={t.interchange}>
                      <ArrowLeftRight aria-hidden="true" className="size-3 text-muted-foreground" />
                      {station.transfers.map(n => {
                        const transferLine = CITY_LINES.find(l => l.id === `${guide.city}:line:${n}`);
                        const color = transferLine?.color;
                        return <span key={n} className="inline-flex min-w-5 items-center justify-center rounded-md px-1.5 py-0.5 text-xs font-bold" aria-label={t.line + " " + persianDigits(n, lang)} style={color ? { backgroundColor: color, color: readableInk(color) } : undefined}>{persianDigits(n, lang)}</span>;
                      })}
                    </span>}
                  </span>
                  <Arrow aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                </Link>
              </div>
            </li>)}
          </ol>
        </section>)}
      </section>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground lg:max-w-3xl">{t.lineGuideSourceNote} <a className="underline focus-visible:outline-2 focus-visible:outline-primary" href={credit.url}>{credit.name}</a></p>
    </div>
  </div>;
}
