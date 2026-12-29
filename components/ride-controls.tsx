"use client";

import { useEffect, useId, useRef, useState } from "react";
import { BellRing, Smartphone, Wifi, X } from "lucide-react";
import { isAndroidTwaSync } from "@/lib/twa";
import { cn } from "@/lib/utils";
import type { Lang } from "@/lib/i18n";
import { androidRideUrl, type RidePlan, type StopAlert } from "@/lib/ride-alerts";
import { pushOption, type PushOption } from "@/lib/ride-push/browser";
import { notificationAccess, RidePermissionGuide } from "./ride-permission-guide";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#cd2235] px-4 text-sm font-semibold text-white hover:bg-[#b91e2f] disabled:opacity-60 " + focus;

function RidePrompt({ plan, initialNative, onCancel, onConfirm }: {
  plan: RidePlan;
  initialNative: boolean;
  onCancel: () => void;
  onConfirm: (native: boolean, option?: PushOption) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [permission] = useState(notificationAccess);
  const [option, setOption] = useState<PushOption | null | undefined>(undefined);
  const fa = plan.lang === "fa";
  const transfer = plan.stops.some(stop => stop.line);
  const dest = plan.stops[plan.stops.length - 1].station;
  const appOnly = permission === "denied" || permission === "unsupported";

  useEffect(() => {
    if (appOnly || initialNative) return;
    let open = true;
    let settled = false;
    const finish = (value: PushOption | null) => {
      if (!open || settled) return;
      settled = true;
      clearTimeout(timeout);
      setOption(value);
    };
    const timeout = window.setTimeout(() => finish(null), 5000);
    void pushOption().then(finish, () => finish(null));
    return () => { open = false; clearTimeout(timeout); };
  }, [appOnly, initialNative]);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  function dismiss() {
    dialog.current?.close();
    onCancel();
  }

  const loading = !initialNative && !appOnly && option === undefined;
  const online = !initialNative && !appOnly && !!option;
  const ModeIcon = initialNative ? Smartphone : online ? Wifi : BellRing;
  const mode = initialNative ? fa ? "صفحهٔ قفل، حتی آفلاین" : "Lock screen, even offline"
    : online ? fa ? "با اینترنت، حتی وقتی متو بسته است" : "Online, even when Metto is closed"
    : fa ? "متو باز و صفحه روشن بماند." : "Keep Metto visible and the screen on.";
  const description = plan.test
    ? fa ? "صدای آزمایشی ۱۰ ثانیه بعد." : "Test chime in 10 seconds."
    : fa
      ? `حدود ۲ دقیقه قبل از ${transfer ? "هر تعویض قطار و " : ""}رسیدن به ${dest}.`
      : `About 2 minutes before ${transfer ? "each transfer and " : ""}arrival at ${dest}.`;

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
            {fa ? "با صدا خبرتان کنیم؟" : "Want a chime?"}
          </h2>
          <button type="button" className={"flex size-11 items-center justify-center rounded-full hover:bg-muted " + focus}
            aria-label={fa ? "بستن" : "Close"} onClick={dismiss}>
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <p className="text-sm leading-6" id={title + "-description"}>{description}</p>
        <div className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-start text-sm leading-5">
          <ModeIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
          <div role="status" className="min-w-0 flex-1">
            <p className="font-semibold">{loading ? fa ? "در حال بررسی هشدار…" : "Checking alert availability…" : mode}</p>
            {!loading && online && <p id={title + "-background"} className="mt-1 text-xs leading-5 text-foreground/80">
              {fa ? "زمان‌ها و اشتراک اعلان موقتاً ذخیره می‌شوند. نام ایستگاه‌ها روی دستگاه می‌ماند."
                : "We temporarily save alert times and your push subscription. Stations stay on this device."}
            </p>}
            {!loading && appOnly && !initialNative && <p className="mt-1 text-xs text-foreground/80">
              {permission === "denied" ? fa ? "اعلان‌ها بسته‌اند. هشدار فقط در متو." : "Notifications blocked. In-app alerts only."
                : fa ? "هشدار فقط در متو." : "In-app alerts only."}
            </p>}
          </div>
        </div>
        {initialNative ? <>
          <RidePermissionGuide fa={fa} native />
          <p className="text-xs leading-5 text-foreground/80">{fa ? "در اپ، تنها در صورت نیاز دسترسی اعلان‌ها و هشدارها را فعال کنید." : "In the app, allow notifications and Alarms & reminders only if asked."}</p>
        </> : permission === "default" && <RidePermissionGuide fa={fa} />}
        <div className="flex items-center gap-2 pt-1">
          <button type="button" className={primary + " flex-1"} data-testid="ride-confirm" disabled={loading}
            aria-describedby={online ? title + "-background" : undefined}
            onClick={() => { if (loading) return; dialog.current?.close(); onConfirm(initialNative, online && option ? option : undefined); }}>
            {fa ? "فعال کردن هشدار" : "Start ride alerts"}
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

  function confirm(native: boolean, option?: PushOption) {
    if (!choice) return;
    setChoice(null);
    if (native) window.location.href = androidRideUrl(choice, previewApk);
    else window.dispatchEvent(new CustomEvent("metto:ride", { detail: { plan: choice, option } }));
  }

  const twa = !!choice && isAndroidTwaSync();
  const android = twa || (!!choice && /Android/i.test(navigator.userAgent));

  return <div data-ride-entry data-testid={demo ? "demo-alerts" : "ride-controls"} className={demo ? "mt-2" : "shrink-0"}>
    {demo ? <div className="flex flex-wrap gap-2">
      {stops.map((stop, index) => (
        <button key={index} type="button" aria-haspopup="dialog" disabled={state !== "off"} className={primary + " flex-1"}
          onClick={() => setChoice({ stops: [stop], lang, test: true })}>
          {stop.line ? fa ? "تست تعویض خط" : "Test transfer" : fa ? "تست مقصد" : "Test destination"}
        </button>
      ))}
    </div> : <button type="button" aria-haspopup="dialog" disabled={state !== "off"} className={cn(primary, "gap-1.5 whitespace-nowrap px-3.5 max-[359px]:px-2.5")}
      onClick={() => setChoice({ stops, lang })}>
      <BellRing className="size-4" aria-hidden="true" />{fa ? "سوار شدم" : "On board"}
    </button>}
    {choice && <RidePrompt plan={choice} initialNative={twa || (previewApk && android)}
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
