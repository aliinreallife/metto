"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { isAndroidTwaSync } from "@/lib/twa";
import type { Lang } from "@/lib/i18n";
import { androidRideUrl, type RidePlan, type StopAlert } from "@/lib/ride-alerts";

export function RideControls({ lang, stops, demo = false, previewApk = false }: { lang: Lang; stops: StopAlert[]; demo?: boolean; previewApk?: boolean }) {
  const fa = lang === "fa";
  const [native, setNative] = useState(false);
  const [android, setAndroid] = useState(false);
  const [state, setState] = useState<string>();
  const eligible = stops.length > 0;
  useEffect(() => {
    if (!eligible) return;
    const sync = () => setState(document.documentElement.dataset.mettoRide);
    function detectPlatform() {
      const twa = isAndroidTwaSync();
      setNative(twa || (previewApk && /Android/i.test(navigator.userAgent)));
      setAndroid(twa || /Android/i.test(navigator.userAgent));
    }
    detectPlatform();
    sync();
    window.addEventListener("metto:ride-state", sync);
    window.dispatchEvent(new Event("metto:prepare-ride"));
    return () => window.removeEventListener("metto:ride-state", sync);
  }, [previewApk, eligible]);
  if (!eligible || state === "on") return null;
  const ready = native || state === "off";
  function begin(selected: StopAlert[]) {
    const plan: RidePlan = { stops: selected, lang, test: demo };
    if (native) {
      window.location.href = androidRideUrl(plan, previewApk);
      return;
    }
    window.dispatchEvent(new CustomEvent("metto:ride", { detail: plan }));
  }
  const style = "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground";
  return <section data-ride-entry data-testid={demo ? "demo-alerts" : "ride-controls"} className="mt-2 rounded-xl border border-border bg-card p-3">
    <div className="flex flex-wrap items-center gap-3">
      {demo ? <>
        <button type="button" disabled={!ready} className={style} onClick={() => begin([stops[0]])}>{fa ? "تست تعویض خط" : "Test transfer"}</button>
        <button type="button" disabled={!ready} className={style} onClick={() => begin([stops[1]])}>{fa ? "تست مقصد" : "Test destination"}</button>
      </> : <button type="button" disabled={!ready} className={style} onClick={() => begin(stops)}>
        <Bell className="size-4" aria-hidden="true" />{fa ? "سوار شدم" : "I’ve boarded"}
      </button>}
      <p className="min-w-32 flex-1 text-xs leading-5 text-muted-foreground">
        {demo ? (fa ? "هشدار آزمایشی پس از ۱۰ ثانیه" : "Sample alert in 10 seconds")
          : (fa ? "هشدار صوتی حدود ۲ دقیقه پیش از تعویض قطار و رسیدن به مقصد. زمان‌ها تخمینی‌اند." : "Sound about 2 min before transfers and arrival. Times are estimates.")}
        {" "}{native ? (fa ? "در برنامه تأیید کنید." : "Confirm in the Android app.") :
          (fa ? "این صفحه را باز و روشن نگه دارید." : "Keep Metto open and the screen awake.")}
      </p>
    </div>
    {android && <label className="mt-2 flex items-center gap-2 text-xs">
      <input type="checkbox" checked={native} onChange={event => setNative(event.target.checked)} />
      {fa ? "هشدار با صفحهٔ قفل‌شده (نیازمند نسخهٔ جدید اندروید)" : "Lock-screen alerts (requires updated Android app)"}
    </label>}
  </section>;
}

export function RideDemo({ lang, previewApk }: { lang: Lang; previewApk: boolean }) {
  const fa = lang === "fa";
  return <RideControls demo previewApk={previewApk} lang={lang} stops={[
    { seconds: 130, station: fa ? "امام خمینی" : "Imam Khomeini", line: 2, direction: fa ? "تهران (صادقیه)" : "Tehran (Sadeghiyeh)" },
    { seconds: 130, station: fa ? "تجریش" : "Tajrish" },
  ]} />;
}
