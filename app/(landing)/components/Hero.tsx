"use client";

import { useMemo, type ReactNode } from "react";
import { GuideLink } from "@/components/guide-link";
import { Globe } from "lucide-react";
import { useMetro } from "@/app/providers";
import { WELCOME_CONTENT } from "../content";
import { persianDigits, STRINGS, type Lang } from "@/lib/i18n";
import { canonicalViewPath } from "@/lib/seo-metadata";
import { CITIES, type CityId } from "@/lib/cities";
import { catalogStations, cityCounts } from "@/lib/city-catalog";
import { getCityPreview, getUntimedCityPlanner } from "@/lib/city-previews";

import { findRoute } from "@/lib/route";
import {
  getAllStations,
  getStation,
  getStationLines,
  isInterchange,
} from "@/lib/metro/selectors";
import { cn } from "@/lib/utils";
import { Reveal } from "./Reveal";
import { ArrowIcon, MapIcon, TrainIcon } from "./Icons";
import { useTehranClock } from "./tehran-clock";

function pad(v: number) {
  return String(v).padStart(2, "0");
}

const HEADWAY = 360; // seconds between departures on the demo corridor

function secondsToClock(total: number, lang: Lang) {
  const w = ((total % 86400) + 86400) % 86400;
  const s = `${pad(Math.floor(w / 3600))}:${pad(Math.floor((w % 3600) / 60))}`;
  return persianDigits(s, lang);
}

function LineBadge({ line, tone = "solid" }: { line: number; tone?: "solid" | "ghost" }) {
  const { lang } = useMetro();
  const t = WELCOME_CONTENT[lang].hero.panel;
  return (
    <span
      className={cn(
        "tnum inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[10px] font-bold leading-none",
        tone === "solid"
          ? "border-primary/40 bg-primary-wash text-primary"
          : "border-border bg-muted text-foreground",
      )}
    >
      <span className="hidden sm:inline">{t.lineLabel}</span>
      {persianDigits(line, lang)}
    </span>
  );
}

function StationRow({
  label,
  name,
  lines,
  time,
  variant,
}: {
  label: string;
  name: string;
  lines: number[];
  time?: string;
  variant: "start" | "end";
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="relative flex h-7 w-7 shrink-0 items-center justify-center">
        <span
          className={cn(
            "h-3.5 w-3.5 rounded-full border-[3px]",
            variant === "start" ? "border-primary bg-background" : "border-foreground bg-primary",
          )}
        />
        {variant === "end" && (
          <span className="absolute h-3.5 w-3.5 rounded-full bg-primary/30 soft-pulse" aria-hidden />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <span className="truncate text-[15px] font-bold">{name}</span>
        {lines.map((l) => (
          <LineBadge key={l} line={l} />
        ))}
      </span>
      {time && <span className="flex shrink-0 flex-col items-end gap-0.5">
        <span className="text-[10px] leading-none text-muted-foreground">{label}</span>
        <span className="tnum text-sm font-bold leading-none">{time}</span>
      </span>}
    </div>
  );
}

function RoutePanel() {
  const { lang } = useMetro();
  const t = WELCOME_CONTENT[lang].hero.panel;
  const clock = useTehranClock();

  const demo = useMemo(() => clock.time ? findRoute("tajrish", "tehran-sadeghiyeh") : null, [clock.time]);
  const origin = getStation("tajrish");
  const dest = getStation("tehran-sadeghiyeh");
  const originLines = origin ? getStationLines(origin.id) : [1];
  const destLines = dest ? getStationLines(dest.id) : [2, 5];

  const sinceLast = clock.seconds % HEADWAY;
  const nextIn = HEADWAY - sinceLast;
  const progress = sinceLast / HEADWAY;
  const base = clock.seconds - sinceLast;

  const arrivals = [1, 2, 3].map((k) => secondsToClock(base + k * HEADWAY, lang));
  const countdown = persianDigits(`${pad(Math.floor(nextIn / 60))}:${pad(nextIn % 60)}`, lang);

  const minutes = demo ? Math.max(1, Math.round(demo.totalSeconds / 60)) : 50;
  const stops = demo?.numStops ?? 22;
  const changes = demo?.numTransfers ?? 1;
  const walkMin = demo ? Math.max(1, Math.round(demo.transferWalkSeconds / 60)) : 3;
  const transferSeg = demo?.segments?.[1];
  const transferId = transferSeg?.stations?.[0] ?? "imam-khomeini";
  const transfer = getStation(transferId);
  const transferLine = transferSeg?.line ?? 2;
  const arriveAt = demo?.estimatedArrival
    ? persianDigits(demo.estimatedArrival, lang)
    : secondsToClock(base + HEADWAY + minutes * 60, lang);

  return (
    <div className="relative overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-2.5">
        <span className="inline-flex items-center gap-2 text-[11px] font-bold text-primary">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full rounded-full bg-primary soft-pulse" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
          </span>
          {t.live}
        </span>
        <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span>{t.localTime}</span>
          <span className="tnum font-bold text-foreground">{clock.time || t.waiting}</span>
        </span>
      </div>

      <div className="px-4 py-4 sm:px-5 sm:py-5">
        <StationRow
          variant="start"
          label={t.depart}
          name={lang === "fa" ? (origin?.name.fa ?? "تجریش") : (origin?.name.en ?? "Tajrish")}
          lines={originLines}
          time={secondsToClock(base + HEADWAY, lang)}
        />

        <div className="relative ms-3.5 h-40">
          <span className="absolute -start-[1.5px] top-0 h-[52%] w-[3px] rounded-full bg-primary" aria-hidden />
          <span
            className="absolute -start-[1.5px] bottom-0 h-[50%] w-[3px] rounded-full bg-foreground/25"
            aria-hidden
          />
          {[8, 17, 26, 35, 42, 63, 73, 83, 93].map((pct) => (
            <span
              key={pct}
              className="absolute -start-[5px] h-[2.5px] w-[10px] rounded-full bg-card"
              style={{ top: `${pct}%` }}
              aria-hidden
            />
          ))}

          <div className="absolute top-[52%] -translate-y-1/2 -start-[7px] flex items-center gap-2">
            <span className="h-3.5 w-3.5 rounded-full border-[3px] border-foreground bg-card" aria-hidden />
            <span className="flex items-center gap-2 rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-bold shadow-sm">
              <ArrowIcon className="h-3 w-3 shrink-0 text-primary rtl:rotate-180" />
              <span className="whitespace-nowrap">
                {t.transferAt} {lang === "fa" ? transfer?.name.fa : transfer?.name.en}
              </span>
              <LineBadge line={transferLine} tone="ghost" />
            </span>
          </div>

          <span
            className="run-rail-v absolute -start-[10px] flex h-5 w-5 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-[0_4px_10px_-4px_rgba(0,0,0,0.6)]"
            aria-hidden
          >
            <TrainIcon className="h-3.5 w-3.5" />
          </span>
        </div>

        <StationRow
          variant="end"
          label={t.arrive}
          name={lang === "fa" ? (dest?.name.fa ?? "صادقیه") : (dest?.name.en ?? "Sadeghiyeh")}
          lines={destLines}
          time={arriveAt}
        />

        <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4">
          {[
            { v: persianDigits(minutes, lang), l: t.duration, u: t.minutes },
            { v: persianDigits(stops, lang), l: t.stops, u: "" },
            { v: persianDigits(changes, lang), l: t.changes, u: "" },
            { v: persianDigits(walkMin, lang), l: t.walk, u: t.minutes },
          ].map((m) => (
            <div key={m.l} className="bg-muted/40 px-2 py-2.5 text-center">
              <dt className="text-[10px] leading-tight text-foreground/80">{m.l}</dt>
              <dd className="tnum mt-1 flex items-baseline justify-center gap-1 text-base font-extrabold leading-none">
                {m.v}
                {m.u && <span className="text-[9px] font-normal text-muted-foreground">{m.u}</span>}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-4 rounded-lg border border-border bg-background p-3.5">
          <div className="flex items-end justify-between gap-3">
            <span className="text-[11px] font-bold text-muted-foreground">{t.nextTrain}</span>
            <span className="tnum text-3xl font-black leading-none tracking-tight text-primary">
              {clock.time ? countdown : "--:--"}
            </span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-track">
            <span
              className="block h-full rounded-full bg-primary transition-[width] duration-1000 ease-linear"
              style={{ width: `${Math.max(2, progress * 100)}%` }}
            />
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
            <span className="text-[10px] text-muted-foreground">{t.following}</span>
            <span className="tnum flex items-center gap-2 text-xs font-bold">
              {arrivals.map((a, i) => (
                <span key={`${a}-${i}`} className={cn(i === 0 ? "text-foreground" : "text-muted-foreground")}>
                  {a}
                </span>
              ))}
            </span>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
            {clock.weekday}
            {clock.date ? ` · ${clock.date}` : ""}
          </span>
          <GuideLink
            href="/stations"
            className="group inline-flex items-center gap-1 font-bold text-foreground transition-colors hover:text-primary"
          >
            {t.note}
          </GuideLink>
        </div>
      </div>
    </div>
  );
}

function UntimedRoutePanel({ city }: { city: Exclude<CityId, "tehran"> }) {
  const planner = getUntimedCityPlanner(city)!;
  const order = planner.getLineStationIds(planner.lines[0].id);
  const { lang } = useMetro();
  const t = STRINGS[lang];
  const from = planner.stations.find(s => s.id === (city === "mashhad" ? "mashhad:station:vakilabad" : order[0]))!;
  const to = planner.stations.find(s => s.id === (city === "mashhad" ? "mashhad:station:airport" : order.at(-1)))!;
  const route = planner.findPath(from.id,to.id)!;
  const line = planner.lines.find(line=>line.id===route.legs[0].lineId)!;
  const intermediate = route.stationIds.slice(1,-1).map(id=>planner.stations.find(station=>station.id===id)!);
  const params = new URLSearchParams({lang,from:from.id,to:to.id});
  const badge=<span className="tnum rounded-md border px-2 py-0.5 text-[10px] font-bold" style={{color:"var(--foreground)",borderColor:`${line.color}55`,backgroundColor:`${line.color}15`}}>{line.names[lang]}</span>;
  return <div data-testid={`${city}-landing-route`} className="relative overflow-hidden rounded-lg border border-border bg-card">
    <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2.5 text-[11px] font-bold"><span>{CITIES.find(c => c.slug === city)!.name[lang]}</span>{badge}</div>
    <div className="px-4 py-5 sm:px-5">
      <p className="mb-5 text-xs text-muted-foreground">{getCityPreview(city) ? t.cityPreviewTrack : city === "isfahan" ? t.isfahanLineOne : t.landingMashhadDirect}</p>
      <div className="flex items-center gap-3"><span aria-hidden className="size-3.5 shrink-0 rounded-full border-[3px]" style={{borderColor:line.color}}/><strong className="text-[15px]">{from.names[lang]}</strong></div>
      <div className="ms-[6px] border-s-2 py-4 ps-5" style={{borderColor:line.color}}>
        <div className="rounded-lg bg-muted/50 px-3 py-3"><p className="text-xs font-semibold">{persianDigits(route.stops,lang)} {t.stops} · {t.routeDirect}</p><p className="mt-2 text-[11px] leading-6 text-muted-foreground">{[intermediate[6],intermediate[12],intermediate[17]].filter(Boolean).map(station=>station.names[lang]).join(" · ")}</p></div>
      </div>
      <div className="flex items-center gap-3"><span aria-hidden className="size-3.5 shrink-0 rounded-full border-[3px]" style={{borderColor:line.color,backgroundColor:line.color}}/><strong className="text-[15px]">{to.names[lang]}</strong></div>
      <GuideLink href={`/${city}/route?${params}`} className="mt-5 flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-accent"><span>{t.findRoute}</span><ArrowIcon aria-hidden className="size-4 rtl:rotate-180"/></GuideLink>
    </div>
  </div>;
}

const TICKER_STATIONS: { fa: string; en: string; line: number }[] = [
  { fa: "تجریش", en: "Tajrish", line: 1 },
  { fa: "قیطریه", en: "Gheytariyeh", line: 1 },
  { fa: "میرداماد", en: "Mirdamad", line: 1 },
  { fa: "شهید بهشتی", en: "Shahid Beheshti", line: 1 },
  { fa: "شهدای هفتم تیر", en: "Haft-e Tir", line: 1 },
  { fa: "دروازه دولت", en: "Darvazeh Dolat", line: 1 },
  { fa: "امام خمینی", en: "Imam Khomeini", line: 1 },
  { fa: "پانزده خرداد", en: "Panzdah-e Khordad", line: 1 },
  { fa: "شهرری", en: "Shahr-e Rey", line: 1 },
  { fa: "کهریزک", en: "Kahrizak", line: 1 },
  { fa: "فرودگاه امام خمینی", en: "IKIA Airport", line: 1 },
  { fa: "فرهنگسرا", en: "Farhangsara", line: 2 },
  { fa: "تهرانپارس", en: "Tehranpars", line: 2 },
  { fa: "دانشگاه علم و صنعت", en: "Elm-o San'at", line: 2 },
  { fa: "امام حسین", en: "Imam Hossein", line: 2 },
  { fa: "دروازه شمیران", en: "Darvazeh Shemiran", line: 2 },
  { fa: "دانشگاه شریف", en: "Sharif University", line: 2 },
  { fa: "صادقیه", en: "Sadeghiyeh", line: 2 },
  { fa: "قائم", en: "Qa'em", line: 3 },
  { fa: "نوبنیاد", en: "Nobonyad", line: 3 },
  { fa: "میدان ولی‌عصر", en: "Vali Asr", line: 3 },
  { fa: "تئاتر شهر", en: "Teatr-e Shahr", line: 3 },
  { fa: "راه‌آهن", en: "Rahahan", line: 3 },
  { fa: "آزادگان", en: "Azadegan", line: 3 },
  { fa: "شهید کلاهدوز", en: "Kolahdooz", line: 4 },
  { fa: "میدان شهدا", en: "Meydan-e Shohada", line: 4 },
  { fa: "میدان انقلاب", en: "Enghelab", line: 4 },
  { fa: "میدان آزادی", en: "Meydan-e Azadi", line: 4 },
  { fa: "ارم سبز", en: "Eram-e Sabz", line: 4 },
  { fa: "کرج", en: "Karaj", line: 5 },
  { fa: "گلشهر", en: "Golshahr", line: 5 },
  { fa: "کوهسار", en: "Kouhsar", line: 6 },
  { fa: "دانشگاه تربیت مدرس", en: "Tarbiat Modarres", line: 6 },
  { fa: "حرم حضرت عبدالعظیم", en: "Haram-e Abdol Azim", line: 6 },
  { fa: "میدان کتاب", en: "Meydan-e Ketab", line: 7 },
  { fa: "برج میلاد", en: "Milad Tower", line: 7 },
  { fa: "میدان صنعت", en: "Meydan-e San'at", line: 7 },
  { fa: "ورزشگاه تختی", en: "Takhti", line: 7 },
];

function Ticker({ cityId }: { cityId?: CityId }) {
  const { lang, cityIds } = useMetro();
  const isFa = lang === "fa";
  const rows = cityId === "tehran" ? TICKER_STATIONS.map(s => ({ ...s, id: s.en, city: "" })) :
    CITIES.filter(c => cityIds.includes(c.slug) && (!cityId || cityId === c.slug)).flatMap(c =>
      catalogStations(cityIds, c.slug).slice(0, 10).map(s => ({ id: s.id, fa: s.names.fa, en: s.names.en,
        line: Number(s.lineIds[0]?.split(":").at(-1)), city: cityId ? "" : c.name[lang] })));
  const copy = (
    <div className="flex shrink-0 items-center gap-6 pe-6 sm:gap-8 sm:pe-8">
      {rows.map((s) => (
        <span key={s.id} className="flex items-center gap-6 whitespace-nowrap sm:gap-8">
          <span className="h-1.5 w-1.5 rounded-full bg-primary/70" aria-hidden />
          <span className="flex items-center gap-1.5 text-xs font-medium">
            <span>{isFa ? s.fa : s.en}</span>
            {s.city && <span className="text-muted-foreground">· {s.city}</span>}
            <span className="tnum rounded bg-muted px-1 text-[10px] font-bold text-foreground">
              {isFa ? `خط ${persianDigits(s.line, lang)}` : `L${s.line}`}
            </span>
          </span>
        </span>
      ))}
    </div>
  );
  return (
    <div
      className="ticker-host mask-fade-x relative overflow-hidden border-y border-border bg-muted/30 py-2.5"
      title={isFa ? "برای توقف ماوس را نگه دارید" : "Hover or tap to pause"}
    >
      <div className="ticker-track" aria-hidden>
        {copy}
        {copy}
      </div>
    </div>
  );
}

function StaticBlock({ children }: { children: ReactNode }) {
  return <div>{children}</div>;
}

export function Hero({ cityId }: { cityId?: CityId }) {
  // On /, paint the heading and expose links even before hydration.
  // Keep the staggered entrance on city pages and the demo panel.
  const HeroBlock = cityId ? Reveal : StaticBlock;
  const { lang, setLang, cityIds } = useMetro();
  const strings = STRINGS[lang];
  const cities = CITIES.filter(c => cityIds.includes(c.slug) && (!cityId || c.slug === cityId));
  const t = { ...WELCOME_CONTENT[lang].hero,
    city: cities.map(c => c.name[lang]).join(" · "),
    sub: cityId === "tehran" ? strings.cityLandingTehran : cityId === "mashhad" ? strings.cityLandingMashhad : cityId === "isfahan" ? strings.cityLandingIsfahan : strings.multiCityDescription,
    ctaPrimary: WELCOME_CONTENT[lang].hero.ctaPrimary,
  };
  const isFa = lang === "fa";
  const counts = cityCounts(cityIds, cityId);
  const stationCount = counts.stations;
  const lineCount = counts.lines;
  const interchangeCount = cityId && cityId !== "tehran" ? catalogStations(cityIds, cityId).filter(s => s.lineIds.length > 1).length : getAllStations().filter((s) => isInterchange(s.id)).length;

  return (
    <section className="relative flex min-h-svh flex-col overflow-hidden" id="hero">
      <div className="bg-blueprint mask-fade-b pointer-events-none absolute inset-0" aria-hidden />
      <div
        className="bg-hatch pointer-events-none absolute -top-24 end-0 h-64 w-64 rounded-lg opacity-70 sm:w-80"
        aria-hidden
      />

      <div className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 pb-10 pt-[max(2.5rem,env(safe-area-inset-top))] sm:px-6 sm:pb-14 sm:pt-16">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-7">
            <HeroBlock>
              <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-border bg-card px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-bold text-primary">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary soft-pulse" aria-hidden />
                  {t.eyebrow}
                </span>
                <span className="text-border" aria-hidden>
                  |
                </span>
                <span>{t.city}</span>
                <span className="text-border" aria-hidden>
                  ·
                </span>
                <span className="tnum">
                  {isFa
                    ? `${persianDigits(stationCount, lang)} ایستگاه · ${persianDigits(lineCount, lang)} خط`
                    : `${stationCount} stations · ${lineCount} ${lineCount === 1 ? "line" : "lines"}`}
                </span>
              </span>
            </HeroBlock>

            <HeroBlock delay={70}>
              <h1 className="mt-5 text-[clamp(2.3rem,7vw,4.2rem)] font-black leading-[1.06] tracking-tight">
                {t.h1a}
                <br />
                <span className="text-primary">{t.h1b}</span>
              </h1>
            </HeroBlock>

            <HeroBlock delay={140}>
              <p className="mt-5 max-w-xl text-base leading-8 text-muted-foreground sm:text-lg sm:leading-9">
                {t.sub}
              </p>
            </HeroBlock>

            <HeroBlock delay={210}>
              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
                <GuideLink
                  href={`${canonicalViewPath(cityId ?? "tehran", "route")}?lang=${lang}`}
                  className="group inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-bold text-primary-foreground shadow-[0_10px_28px_-14px_var(--primary)] transition-all duration-200 hover:brightness-110 active:scale-[0.98]"
                >
                  {t.ctaPrimary}
                  <ArrowIcon className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1" />
                </GuideLink>
                <GuideLink
                  href={`${canonicalViewPath(cityId ?? "tehran", "map")}?lang=${lang}`}
                  className="group inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-border bg-card px-6 text-sm font-bold transition-all duration-200 hover:border-foreground hover:bg-muted active:scale-[0.98]"
                >
                  <MapIcon className="h-4 w-4 text-primary transition-transform duration-300 group-hover:scale-110" />
                  {t.ctaSecondary}
                </GuideLink>
                <button
                  type="button"
                  onClick={() => setLang(lang === "en" ? "fa" : "en")}
                  className="inline-flex h-12 w-full items-center justify-center gap-1.5 rounded-lg border border-border px-4 text-sm font-bold transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:w-auto"
                  aria-label={lang === "en" ? "فارسی — Toggle language" : "EN — تغییر زبان"}
                >
                  <Globe className="size-4 shrink-0" />
                  <span className="leading-none">{lang === "en" ? "فارسی" : "EN"}</span>
                </button>
              </div>
            </HeroBlock>

            <nav aria-label={strings.chooseCity} data-testid="landing-city-links" className="mt-3 flex flex-wrap gap-x-4 text-xs font-medium text-muted-foreground">
              {CITIES.filter(c => cityIds.includes(c.slug)).map(c => <GuideLink key={c.slug} href={`${canonicalViewPath(c.slug, "route")}?lang=${lang}`} className="inline-flex min-h-[44px] items-center underline decoration-border underline-offset-4 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">{c.name[lang]}{c.release === "preview" && <span className="ms-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px] text-foreground/80">{strings.cityPreviewLabel}</span>}</GuideLink>)}
              <GuideLink href={`/cities?lang=${lang}`} className="inline-flex min-h-[44px] items-center underline decoration-border underline-offset-4 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">{strings.allCities}</GuideLink>
            </nav>

            <HeroBlock delay={270}>
              <p className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                {t.trust.map((item, i) => (
                  <span key={item} className="inline-flex items-center gap-2.5">
                    {i > 0 && (
                      <span className="text-primary/60" aria-hidden>
                        ·
                      </span>
                    )}
                    <span className="font-medium">{item}</span>
                  </span>
                ))}
              </p>
            </HeroBlock>

            <HeroBlock delay={330}>
              <dl className="mt-9 flex flex-wrap items-stretch gap-px overflow-hidden rounded-lg border border-border bg-border">
                {[
                  { v: persianDigits(stationCount, lang), l: isFa ? "ایستگاه" : "stations" },
                  { v: persianDigits(lineCount, lang), l: isFa ? "خط" : "lines" },
                  cityId ? { v: persianDigits(interchangeCount, lang), l: isFa ? "تقاطع" : "interchanges" }
                    : { v: persianDigits(counts.cities, lang), l: strings.cityCities },
                ].map((s) => (
                  <div
                    key={s.l}
                    className="group flex-1 bg-card px-4 py-3 transition-colors duration-300 hover:bg-muted sm:px-6"
                  >
                    <dt className="tnum text-2xl font-black leading-none tracking-tight transition-colors duration-300 group-hover:text-primary sm:text-3xl">
                      {s.v}
                    </dt>
                    <dd className="mt-1.5 text-[11px] text-muted-foreground">{s.l}</dd>
                  </div>
                ))}
              </dl>
            </HeroBlock>
          </div>

          <div className="lg:col-span-5">
            <Reveal delay={180} className="lg:ms-auto lg:max-w-sm">
              <div className={cityId && cityId !== "tehran" ? undefined : "drift-y"}>
                {cityId && cityId !== "tehran" ? <UntimedRoutePanel city={cityId} /> : <RoutePanel />}
              </div>
              <p className="mt-3 text-center text-[11px] text-muted-foreground">
                {cityId && getCityPreview(cityId) ? strings.cityPreviewLabel : cityId === "mashhad" ? strings.cityPreviewBadge : cityId === "isfahan" ? strings.isfahanPublishedTimes : isFa
                  ? "نمایش واقعی زمان‌بندی — همین حالا در تهران"
                  : "Real timetable, right now in Tehran"}
              </p>
            </Reveal>
          </div>
        </div>
      </div>

      <Ticker cityId={cityId} />
    </section>
  );
}
