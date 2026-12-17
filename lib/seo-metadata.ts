import type { Metadata } from "next";
import { cityHref, getCityMeta, type CityId, type CityView } from "./cities";
import type { Lang } from "./i18n";

export function canonicalViewPath(city: CityId | "all", view: CityView) {
  return cityHref(city, view, city === "tehran");
}

export function getViewSeo(city: CityId, view: CityView, lang: Lang = "fa") {
  const meta = getCityMeta(city)!;
  const name = meta.name[lang];
  const fa = lang === "fa";
  const titles = fa ? {
    route: meta.timing ? (city === "tehran" ? "مسیریاب مترو تهران | محاسبه زمان سفر و قطار بعدی" : `مسیریابی و محاسبه زمان سفر با مترو ${name}`) : `مسیریاب مترو ${name} | مسیر و تعویض خط`,
    map: `نقشه مترو ${name}${city === "tehran" ? " آنلاین" : ""} | خطوط و ایستگاه‌ها`,
    stations: `ایستگاه‌های مترو ${name} | ${city === "tehran" ? "امکانات و خطوط" : "فهرست و اطلاعات ایستگاه‌ها"}`,
    nearby: city === "tehran" ? "نزدیک‌ترین ایستگاه مترو به من | فاصله و مسیر" : `نزدیک‌ترین ایستگاه مترو ${name} | فاصله و مسیر`,
  } : {
    route: meta.timing ? `${name} Metro Route Planner | Arrival Time & Next Train` : `${name} Metro Route Planner | Routes & Transfers`,
    map: `${name} Metro Map | Lines & Stations`,
    stations: city === "tehran" ? "Tehran Metro Stations | Amenities & Lines" : `${name} Metro Stations | Station Directory`,
    nearby: city === "tehran" ? "Nearest Metro Station | Distance & Route" : `Nearest ${name} Metro Station | Distance & Route`,
  };
  const descriptions = fa ? {
    route: meta.timing ? `مدت زمان سفر با مترو ${name} را محاسبه کن؛ مبدأ و مقصد، تعویض خط، زمان تقریبی رسیدن و قطار بعدی را در متو ببین.` : `مبدأ و مقصد مترو ${name} را انتخاب کن و مسیر، ایستگاه‌ها و تعویض خط را ببین. زمان‌بندی قطارها هنوز در دسترس نیست.`,
    map: `نقشه آنلاین خطوط و ایستگاه‌های مترو ${name} را ببین و از روی نقشه مسیر سفرت را پیدا کن.`,
    stations: `فهرست ایستگاه‌های مترو ${name}، خطوط و اطلاعات موجود هر ایستگاه${meta.timing ? " و برنامه حرکت قطارها" : ""} را بررسی کن.`,
    nearby: `با موقعیت مکانی یا انتخاب ایستگاه، نزدیک‌ترین ایستگاه مترو ${name} را پیدا کن و فاصله را ببین.`,
  } : {
    route: meta.timing ? `Plan a ${name} metro journey with estimated travel time, transfers and train departures.` : `Find a ${name} metro route and transfers. Timetables are not available yet.`,
    map: `Explore the ${name} metro map, lines and stations.`,
    stations: `Explore ${name} metro stations, lines and available station information.`,
    nearby: `Find nearby ${name} metro stations using your location or a selected station.`,
  };
  return { title: titles[view], description: descriptions[view], canonical: canonicalViewPath(city, view) };
}

export function viewDocumentTitle(city: CityId, view: CityView, lang: Lang) {
  return getViewSeo(city, view, lang).title + (lang === "fa" ? " | متو" : " | metto");
}

// Search and share descriptions only. ViewFallback also renders getViewSeo() on screen.
const tehranHeadDescriptions: Partial<Record<CityView, string>> = {
  route: "برای محاسبه مدت زمان سفر با مترو تهران، مبدأ و مقصد را انتخاب کن. زمان تقریبی رسیدن به مقصد، محل تعویض خط و زمان حرکت قطار بعدی را ببین.",
  map: "نقشه مترو تهران را بزرگ کن تا خطوط و ایستگاه‌های تقاطعی را ببینی. برای دیدن امکانات و جزئیات هر ایستگاه، آن را روی نقشه انتخاب کن.",
  nearby: "با موقعیت مکانی خودت یا انتخاب دستی یک ایستگاه، نزدیک‌ترین ایستگاه‌های مترو تهران را پیدا کن. فاصله‌ها را ببین و نتایج را بر اساس امکانات فیلتر کن.",
};

export function viewMetadata(city: CityId, view: CityView): Metadata {
  const { title, description: defaultDescription, canonical } = getViewSeo(city, view);
  const description = city === "tehran" ? (tehranHeadDescriptions[view] ?? defaultDescription) : defaultDescription;
  const socialTitle = viewDocumentTitle(city, view, "fa");
  const image = { url: "/socialprev.png", width: 1731, height: 909, alt: "متو - مسیریاب مترو", type: "image/png" };
  return {
    title, description, alternates: { canonical },
    openGraph: { title: socialTitle, description, url: `https://metto.ir${canonical}`, siteName: "متو", locale: "fa_IR", type: "website", images: [image] },
    twitter: { card: "summary_large_image", title: socialTitle, description, images: [image.url] },
    ...(getCityMeta(city)?.release === "preview" ? { robots: { index: false, follow: false } } : {}),
  };
}
