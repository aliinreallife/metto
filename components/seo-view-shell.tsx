"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useMetro } from "@/app/providers";
import { getCityMeta, type CityId, type CityView } from "@/lib/cities";
import { canonicalViewPath, getViewSeo, viewDocumentTitle } from "@/lib/seo-metadata";

export function RegionalViewTitle({ city, view, headingOnly = false }: { city: CityId; view: CityView; headingOnly?: boolean }) {
  const { lang } = useMetro();
  useEffect(() => {
    if (!headingOnly) document.title = viewDocumentTitle(city, view, lang);
  }, [city, view, lang, headingOnly]);
  if (view !== "map" && !(headingOnly && view === "route")) return null;
  return <h1 className="sr-only">{getViewSeo(city, view, lang).title.split(" | ")[0]}</h1>;
}

export function ViewFallback({ city, view, includeHeading = true }: { city: CityId; view: CityView; includeHeading?: boolean }) {
  const { lang } = useMetro();
  const seo = getViewSeo(city, view, lang);
  const meta = getCityMeta(city)!;
  const views: CityView[] = ["route", "map", "stations", "nearby"];
  return <div className="mx-auto w-full max-w-xl p-4 text-sm text-muted-foreground">
    {includeHeading && <h1 className="text-base font-semibold text-foreground">{seo.title.split(" | ")[0]}</h1>}
    <p className="mt-2 leading-relaxed">{seo.description}</p>
    <nav aria-label={lang === "fa" ? "راهنمای مترو" : "Metro guide"} className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
      <Link href={`/${city}`}>{lang === "fa" ? `مترو ${meta.name.fa}` : `${meta.name.en} Metro`}</Link>
      {views.filter(v => v !== view).map(v => <Link key={v} href={canonicalViewPath(city, v)} className="underline underline-offset-4">{getViewSeo(city, v, lang).title.split(" | ")[0]}</Link>)}
    </nav>
  </div>;
}
