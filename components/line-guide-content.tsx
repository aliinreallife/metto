"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useMetro } from "@/app/providers";
import { getCityMeta } from "@/lib/cities";
import { STRINGS, persianDigits } from "@/lib/i18n";
import { canonicalViewPath } from "@/lib/seo-metadata";
import type { LineGuide } from "@/lib/line-seo";
import { cityDataCredit } from "@/lib/data-credit";

const linkClass = "inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary";

export function LineGuideContent({ guide }: { guide: LineGuide }) {
  const { lang } = useMetro();
  const fa = lang === "fa";
  const t = STRINGS[lang];
  const city = getCityMeta(guide.city)!;
  const title = fa ? `خط ${persianDigits(guide.number, lang)} مترو ${city.name.fa}` : `${city.name.en} Metro Line ${guide.number}`;
  const suffix = fa ? "" : "?lang=en";
  const count = new Set(guide.groups.flatMap(group => group.stations.map(station => station.id))).size;
  const credit = cityDataCredit(guide.city);

  useEffect(() => {
    document.title = title + (fa ? " | مسیر و ایستگاه‌ها | متو" : " | Route & Stations | metto");
  }, [title, fa]);

  return <div dir={fa ? "rtl" : "ltr"} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-background text-foreground">
    <div className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-4 sm:py-6">
      <nav aria-label={t.lineGuideBreadcrumb} className="flex flex-wrap gap-1">
        <Link className={linkClass} href={`/${guide.city}${suffix}`}>{fa ? `مترو ${city.name.fa}` : `${city.name.en} Metro`}</Link>
        <Link className={linkClass} href={canonicalViewPath(guide.city, "stations") + suffix}>{t.tabStations}</Link>
      </nav>
      <header className="rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg font-bold" aria-hidden="true" style={{ backgroundColor: guide.color, color: guide.onColor }}>{persianDigits(guide.number, lang)}</span>
          <h1 className="text-xl font-extrabold">{title}</h1>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{persianDigits(count, lang)} {t.stops} · {t.lineGuideBoarding}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" href={canonicalViewPath(guide.city, "route") + suffix}>{t.findRoute}</Link>
          <Link className={linkClass} href={canonicalViewPath(guide.city, "map") + suffix}>{t.tabMap}</Link>
        </div>
        {!guide.timing && <p className="mt-3 text-sm text-muted-foreground">{t.lineGuideNoTimes}</p>}
      </header>
      {guide.groups.map(group => <section key={group.id} className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-base font-bold">{group.stations[0].name[lang]} — {group.stations.at(-1)!.name[lang]}</h2>
        <ol className="mt-4 space-y-1">
          {group.stations.map(station => <li key={station.id} className="flex items-center gap-2 border-s-2 ps-3" style={{ borderColor: guide.color }}>
            <div className="min-w-0 flex-1">
              <Link className={linkClass} href={station.href ? station.href + suffix : canonicalViewPath(guide.city, "map") + "?" + new URLSearchParams({ station: station.localId, lang })}>{station.name[lang]}</Link>
              {station.transfers.length > 0 && <p className="px-2 pb-2 text-xs text-muted-foreground">{t.interchange} · {station.transfers.map(n => `${t.line} ${persianDigits(n, lang)}`).join(fa ? "، " : ", ")}</p>}
            </div>
          </li>)}
        </ol>
      </section>)}
      <p className="text-xs leading-relaxed text-muted-foreground">{t.lineGuideSourceNote} <a className="underline focus-visible:outline-2 focus-visible:outline-primary" href={credit.url}>{credit.name}</a></p>
    </div>
  </div>;
}
