"use client";

import { useEffect, useId, useRef, useState } from "react";
import { BellRing, X } from "lucide-react";
import { isAndroidTwaSync } from "@/lib/twa";
import type { Lang } from "@/lib/i18n";
import { androidRideUrl, type RidePlan, type StopAlert } from "@/lib/ride-alerts";
import { notificationAccess, RidePermissionGuide } from "./ride-permission-guide";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#cd2235] px-4 text-sm font-semibold text-white hover:bg-[#b91e2f] disabled:opacity-60 " + focus;

function RidePrompt({ plan, android, initialNative, onCancel, onConfirm }: {
  plan: RidePlan;
  android: boolean;
  initialNative: boolean;
  onCancel: () => void;
  onConfirm: (native: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [native, setNative] = useState(initialNative);
  const [permission] = useState(notificationAccess);
  const fa = plan.lang === "fa";
  const transfer = plan.stops.some(stop => stop.line);
  const dest = plan.stops[plan.stops.length - 1].station;
  const appOnly = !native && (permission === "denied" || permission === "unsupported");

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  function dismiss() {
    dialog.current?.close();
    onCancel();
  }

  const description = plan.test
    ? fa ? "صدای آزمایشی را ۱۰ ثانیه دیگر می‌شنوید." : "Hear a sample chime in 10 seconds."
    : fa
      ? `حدود ۲ دقیقه پیش از ${transfer ? "تعویض قطار و " : ""}رسیدن به ${dest} با صدا خبرتان می‌کنیم.`
      : `We’ll chime about 2 minutes before ${transfer ? "each transfer and " : ""}arrival at ${dest}.`;

  return (
    <dialog ref={dialog} lang={plan.lang} dir={fa ? "rtl" : "ltr"} aria-labelledby={title} aria-describedby={title + "-description"}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/60"
      onCancel={event => { event.preventDefault(); dismiss(); }}
      onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
      <div className="space-y-3 p-4 text-start sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-wash text-primary">
            <BellRing aria-hidden="true" className="size-5" />
          </span>
          <h2 id={title} className="flex-1 text-base font-bold">
            {fa ? "هشدار سفر می‌خواهید؟" : "Want ride alerts?"}
          </h2>
          <button type="button" className={"flex size-11 items-center justify-center rounded-full hover:bg-muted " + focus}
            aria-label={fa ? "بستن" : "Close"} onClick={dismiss}>
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <p className="text-sm leading-6" id={title + "-description"}>{description}</p>
        {android && <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={native} onChange={event => setNative(event.target.checked)} />
          {fa ? "هشدار روی صفحهٔ قفل با اپ متو" : "Lock-screen alerts with the Metto app"}
        </label>}
        {(native || permission === "default") && <RidePermissionGuide fa={fa} native={native} />}
        <p className="text-xs leading-5 text-foreground/80">
          {native
            ? fa ? "در صورت درخواست، دسترسی «هشدارها و یادآورها» را هم فعال کنید." : "Allow Alarms & reminders if asked."
            : <>
              {appOnly && (permission === "denied"
                ? fa ? "اعلان‌ها بسته‌اند. فقط داخل متو خبرتان می‌کنیم. " : "Notifications are blocked. Alerts will play in Metto only. "
                : fa ? "هشدار فقط داخل متو پخش می‌شود. " : "Alerts will play in Metto only. ")}
              {fa ? "متو را باز و صفحه را روشن نگه دارید." : "Keep Metto open and the screen awake."}
            </>}
        </p>
        <div className="flex items-center gap-2 pt-1">
          <button type="button" className={primary + " flex-1"} data-testid="ride-confirm" onClick={() => { dialog.current?.close(); onConfirm(native); }}>
            {native ? fa ? "ادامه در اپ" : "Continue in app" : fa ? "بله، خبرم کن" : "Yes, notify me"}
          </button>
          <button type="button" className={"min-h-11 rounded-xl px-4 text-sm font-medium hover:bg-muted " + focus} onClick={dismiss}>
            {fa ? "فعلاً نه" : "Not now"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function RideControls({ lang, stops, demo = false, previewApk = false }: { lang: Lang; stops: StopAlert[]; demo?: boolean; previewApk?: boolean }) {
  const fa = lang === "fa";
  const [choice, setChoice] = useState<RidePlan | null>(null);
  const [state, setState] = useState<string>();
  const eligible = stops.length > 0;
  useEffect(() => {
    if (!eligible) return;
    const sync = () => setState(document.documentElement.dataset.mettoRide);
    sync();
    window.addEventListener("metto:ride-state", sync);
    window.dispatchEvent(new Event("metto:prepare-ride"));
    return () => window.removeEventListener("metto:ride-state", sync);
  }, [eligible]);
  if (!eligible || state === "on") return null;

  function confirm(native: boolean) {
    if (!choice) return;
    setChoice(null);
    if (native) window.location.href = androidRideUrl(choice, previewApk);
    else window.dispatchEvent(new CustomEvent("metto:ride", { detail: choice }));
  }

  const twa = !!choice && isAndroidTwaSync();
  const android = twa || (!!choice && /Android/i.test(navigator.userAgent));

  return <div data-ride-entry data-testid={demo ? "demo-alerts" : "ride-controls"} className="mt-2">
    {demo ? <div className="flex flex-wrap gap-2">
      {stops.map((stop, index) => (
        <button key={index} type="button" aria-haspopup="dialog" disabled={state !== "off"} className={primary + " flex-1"}
          onClick={() => setChoice({ stops: [stop], lang, test: true })}>
          {stop.line ? fa ? "تست تعویض خط" : "Test transfer" : fa ? "تست مقصد" : "Test destination"}
        </button>
      ))}
    </div> : <button type="button" aria-haspopup="dialog" disabled={state !== "off"} className={primary + " w-full"}
      onClick={() => setChoice({ stops, lang })}>
      <BellRing className="size-4" aria-hidden="true" />{fa ? "سوار شدم" : "On board"}
    </button>}
    {choice && <RidePrompt plan={choice} android={android} initialNative={twa || (previewApk && android)}
      onCancel={() => setChoice(null)} onConfirm={confirm} />}
  </div>;
}

export function RideDemo({ lang, previewApk }: { lang: Lang; previewApk: boolean }) {
  const fa = lang === "fa";
  return <RideControls demo previewApk={previewApk} lang={lang} stops={[
    { seconds: 130, station: fa ? "امام خمینی" : "Imam Khomeini", line: 2, direction: fa ? "تهران (صادقیه)" : "Tehran (Sadeghiyeh)" },
    { seconds: 130, station: fa ? "تجریش" : "Tajrish" },
  ]} />;
}
