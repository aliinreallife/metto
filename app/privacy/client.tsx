"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { AnalyticsSettingsButton } from "@/components/analytics-consent";
import { useMetro } from "@/app/providers";

const REPO_URL = "https://github.com/aliinreallife/metto";
const DATA_URL = "https://github.com/aliinreallife/metto-data";
const REYMIT_URL = "https://reymit.ir/aliinreallife";

type Section = { h: string; ps: string[] };

const COPY: Record<"fa" | "en", { title: string; intro: string; back: string; sections: Section[] }> = {
  fa: {
    title: "حریم خصوصی",
    intro:
      "متو بدون ثبت‌نام کار می‌کند. اینجا می‌بینید چه داده‌ای روی دستگاه می‌ماند و چه چیزی ارسال می‌شود.",
    back: "بازگشت به مسیریاب",
    sections: [
      {
        h: "موقعیت مکانی",
        ps: [
          "موقعیت مکانی فقط برای پیدا کردن ایستگاه‌های نزدیک و تعیین مبدأ استفاده می‌شود؛ محاسبه نزدیک‌ترین ایستگاه روی خود گوشی انجام می‌شود.",
          "می‌توانید به‌جای دادن دسترسی، ایستگاه را دستی انتخاب کنید.",
        ],
      },
      {
        h: "جستجوی مکان",
        ps: [
          "وقتی نام یک مکان را جستجو می‌کنید، متن جستجو به سرویس Nominatim اوپن‌استریت‌مپ فرستاده می‌شود. وقتی موقعیت GPS به نام محله تبدیل می‌شود، مختصات به همین سرویس فرستاده می‌شود.",
        ],
      },
      {
        h: "نقشه",
        ps: ["تصویرهای نقشه از CARTO و Esri بارگذاری می‌شوند. نام و نشان آن‌ها روی نقشه دیده می‌شود."],
      },
      {
        h: "مسیر پیاده‌روی",
        ps: [
          "برای پیدا کردن مسیر خیابانی پیاده‌روی، مختصات ابتدا و انتهای بخش‌های پیاده‌روی از طریق متو به openrouteservice فرستاده می‌شود. کلید سرویس در مرورگر قرار نمی‌گیرد.",
          "مسیرهای دریافت‌شده روی دستگاه ذخیره می‌شوند تا دوباره و آفلاین هم قابل استفاده باشند. اگر مسیر خیابانی موجود نباشد، فاصله و زمان با برچسب تقریبی نمایش داده می‌شود.",
        ],
      },
      {
        h: "آمار فنی",
        ps: [
          "ارسال آمار استفاده و عملکرد کاملاً اختیاری است. تنها با اجازه شما، Vercel Analytics و Speed Insights و در صورت فعال بودن، Google Analytics 4 بارگذاری می‌شوند. بدون اجازه هیچ‌کدام فعال نمی‌شوند.",
          "آمار فقط شامل دسته کلی صفحه، رویدادهای کلی برنامه (برنامه‌ریزی مسیر، سوار شدن و نمایش هشدار داخل برنامه) و اطلاعات فنی است. نام، شناسه حساب، موقعیت دقیق، مبدأ و مقصد، متن جستجو و جزئیات مسیر برای آمار ارسال نمی‌شوند.",
          "گوگل ممکن است از کوکی آماری با شناسه تصادفی دستگاه و اطلاعات فنی مانند IP برای آمار عمومی استفاده کند؛ شخصی‌سازی تبلیغات غیرفعال است. می‌توانید در تنظیمات آمار استفاده اجازه را پس بگیرید؛ ارسال متوقف می‌شود و کوکی‌های GA حذف می‌شوند. انتخاب شما فقط در مرورگر ذخیره می‌شود. آمار آفلاین بعداً ارسال نمی‌شود.",
        ],
      },
      {
        h: "داده‌های برنامه",
        ps: [
          "زمان‌بندی‌ها و اطلاعات تعطیلات از خود metto.ir دانلود می‌شوند و بررسی اتصال اینترنت هم با سرویس خود برنامه انجام می‌شود.",
          "تقویم تعطیلات در سمت سرور به‌روز می‌شود؛ هیچ اطلاعاتی درباره شما به آن سرویس فرستاده نمی‌شود.",
        ],
      },
      {
        h: "هشدار سفر",
        ps: [
          "هشدارهای داخل متو و هشدار صفحهٔ قفل اپ اندروید روی دستگاه تنظیم می‌شوند. در مرورگر برای هشدار آفلاین، متو باید باز و صفحه روشن باشد.",
          "با فعال کردن هشدار سفر، اگر هشدار اینترنتی در پس‌زمینه در دسترس باشد، اشتراک اعلان مرورگر، شناسهٔ تصادفی و زمان هشدارها تا پایان سفر و حداکثر شش ساعت نزد متو می‌ماند. نام ایستگاه‌ها و متن هشدار روی دستگاه می‌مانند. سرویس اعلان مرورگر برای تحویل پیام به اینترنت نیاز دارد.",
          "«پایان سفر» هشدارها را روی دستگاه لغو می‌کند. اگر آنلاین باشید درخواست حذف هم ارسال می‌شود. داده‌های محدودسازی درخواست‌ها تا ده دقیقه می‌مانند.",
        ],
      },
      {
        h: "ذخیره‌سازی روی گوشی شما",
        ps: [
          "زبان، انتخاب‌های مسیر و حافظه نصب فقط در مرورگر شما می‌ماند. پوسته برنامه و داده‌ها برای استفاده آفلاین روی گوشی ذخیره می‌شوند.",
          "حساب کاربری وجود ندارد. پاک کردن داده‌های سایت، اطلاعات این مرورگر را حذف می‌کند. برای قطع اعلان‌ها دسترسی آن‌ها را در مرورگر ببندید.",
        ],
      },
      {
        h: "حمایت مالی",
        ps: [
          "حمایت کاملاً اختیاری است و از طریق سایت ریمیت انجام می‌شود؛ هیچ قابلیت یا محتوایی در ازای پرداخت باز نمی‌شود.",
        ],
      },
      {
        h: "منبع و تماس",
        ps: [
          "متو متن‌باز است و داده‌ها در metto-data نگهداری می‌شوند؛ منابع و مشارکت‌کنندگان هم همان‌جا ثبت شده‌اند. گزارش خطا و پیشنهاد در گیت‌هاب انجام می‌شود.",
        ],
      },
    ],
  },
  en: {
    title: "Privacy",
    intro:
      "Metto works without an account. Here’s what stays on your device and what is shared.",
    back: "Back to route planner",
    sections: [
      {
        h: "Location",
        ps: [
          "Your location is only used to find nearby stations and to set your origin; the nearest-station math runs on your own device.",
          "You can pick a station manually instead of granting access.",
        ],
      },
      {
        h: "Place search",
        ps: [
          "When you search for a place name, the search text is sent to OpenStreetMap's Nominatim service. When a GPS fix is turned into a neighborhood name, the coordinates are sent to the same service.",
        ],
      },
      {
        h: "Map",
        ps: ["Map imagery loads from CARTO and Esri. Their attribution is shown on the map."],
      },
      {
        h: "Walking routes",
        ps: [
          "To find pedestrian street routes, the endpoints of walking sections are sent through metto to openrouteservice. The service key is never sent to your browser.",
          "Loaded paths are stored on your device for reuse, including offline. When no street path is available, walking distance and time are labelled approximate.",
        ],
      },
      {
        h: "Analytics",
        ps: [
          "Usage and performance analytics are optional. Only after you allow them do Vercel Analytics and Speed Insights, and Google Analytics 4 if configured, load. None is enabled without permission.",
          "Analytics uses broad page categories, generic app events (route planned, boarded and an in-app alert shown), and technical metrics. Names, account IDs, precise location, station pairs, search text and trip details are not sent for analytics.",
          "Google may use an analytics cookie with a random browser identifier and technical data such as IP for aggregate statistics; advertising personalization is disabled. Withdraw in Analytics settings at any time to stop measurement and remove GA cookies. Your choice stays in your browser. Offline activity is not sent later.",
        ],
      },
      {
        h: "App data",
        ps: [
          "Timetables and holiday data download from metto.ir itself, and connectivity is checked with the app's own endpoint.",
          "The holiday calendar refreshes server-side; nothing about you is sent to that service.",
        ],
      },
      {
        h: "Ride alerts",
        ps: [
          "In-app alerts and Android lock-screen alarms run on your device. Offline, keep the web planner visible and the screen on.",
          "When you start ride alerts and online background delivery is available, Metto temporarily stores the browser push subscription, random ID and alert times for the trip, for up to six hours. Station names and instructions stay on your device. The browser’s push service needs internet to deliver a reminder.",
          "End ride cancels locally and requests deletion when online. Rate-limit counters expire after ten minutes. Your browser may retain notification permission and its subscription until you revoke access.",
        ],
      },
      {
        h: "On-device storage",
        ps: [
          "Language, route selections and install memory stay only in your browser. The app shell and data are cached on the device for offline use.",
          "Clearing site data removes local data. Missed reminders are discarded when the next ride registers. Clearing data offline does not immediately erase a pending server schedule.",
        ],
      },
      {
        h: "Donations",
        ps: [
          "Donating is fully voluntary and goes through the Reymit website — no feature or content is unlocked by paying.",
        ],
      },
      {
        h: "Source & contact",
        ps: [
          "metto is open source and its data is maintained in metto-data, with original sources and contributors credited there. Bug reports and ideas live on GitHub.",
        ],
      },
    ],
  },
};

function Links({ lang }: { lang: "fa" | "en" }) {
  const cls =
    "font-medium text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary";
  return (
    <>
      {lang === "fa" ? (
        <p className="mt-6 border-t border-border pt-4 text-sm leading-8 text-muted-foreground">
          <a href={REPO_URL} target="_blank" rel="noreferrer noopener" className={cls}>
            گیت‌هاب متو
          </a>
          {" · "}
          <a href={DATA_URL} target="_blank" rel="noreferrer noopener" className={cls}>
            داده‌های مترو
          </a>
          {" · "}
          <a href={REYMIT_URL} target="_blank" rel="noreferrer noopener" className={cls}>
            ریمیت
          </a>
        </p>
      ) : (
        <p className="mt-6 border-t border-border pt-4 text-sm leading-8 text-muted-foreground">
          <a href={REPO_URL} target="_blank" rel="noreferrer noopener" className={cls}>
            metto on GitHub
          </a>
          {" · "}
          <a href={DATA_URL} target="_blank" rel="noreferrer noopener" className={cls}>
            metro dataset
          </a>
          {" · "}
          <a href={REYMIT_URL} target="_blank" rel="noreferrer noopener" className={cls}>
            Reymit
          </a>
        </p>
      )}
    </>
  );
}

export function PrivacyPage() {
  const { lang } = useMetro();
  const c = COPY[lang];
  const isFa = lang === "fa";

  useEffect(() => {
    const suffix = isFa ? " | متو" : " | metto";
    document.title = c.title + suffix;
  }, [c.title, isFa]);

  return (
    <main className="flex size-full flex-col bg-background text-foreground">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <article className="mx-auto w-full max-w-xl px-4 py-6 md:py-8">
          <div className="flex items-center gap-3">
            <Link
              href="/route"
              aria-label={c.back}
              title={c.back}
              className="group inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-sm transition hover:border-primary/40 hover:bg-primary/5 hover:text-primary active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {isFa ? (
                <ArrowRight aria-hidden="true" className="size-4 transition-transform group-hover:translate-x-0.5" />
              ) : (
                <ArrowLeft aria-hidden="true" className="size-4 transition-transform group-hover:-translate-x-0.5" />
              )}
            </Link>
            <h1 className="text-xl font-black tracking-tight md:text-2xl">{c.title}</h1>
          </div>
          <p className="mt-3 text-sm leading-8 text-muted-foreground">{c.intro}</p>
          {c.sections.map((s) => (
            <section key={s.h} className="mt-6">
              <h2 className="text-base font-bold">{s.h}</h2>
              {s.ps.map((p) => (
                <p key={p} className="mt-2 text-sm leading-8 text-muted-foreground">
                  {p}
                </p>
              ))}
            </section>
          ))}
          <div className="mt-4"><AnalyticsSettingsButton /></div>
          <Links lang={lang} />
        </article>
      </div>
    </main>
  );
}
