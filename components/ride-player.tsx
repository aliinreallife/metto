"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { viewFromPath } from "@/lib/cities";
import { ArrowLeftRight, BellRing, Clock3, MapPin, Smartphone, TrainFront, Wifi, X } from "lucide-react";
import { STRINGS } from "@/lib/i18n";
import { notificationAccess, RidePermissionGuide } from "./ride-permission-guide";
import { CHIME_RATE, renderChime, type RideCue } from "@/lib/ride-chime";
import { trackAnalytics } from "@/lib/analytics";
import { alertDelay, describeStop, type RidePlan } from "@/lib/ride-alerts";
import { cancelPush, schedulePush, subscribe, type ActiveRide, type PushOption } from "@/lib/ride-push/browser";
import { RIDE_NOTIFICATION_ICONS, rideNotificationAttention, takeNotice } from "@/lib/ride-push/inbox";

type Message = {
  title: string;
  body: string;
  fa: boolean;
  finished: boolean;
  kind: "waiting" | "transfer" | "destination";
  nextStation?: string;
  nextAlertAt?: number;
};
const key = "metto.ride.v1";

// Remember only the number of successful background-alert activations on
// this device. Demo trips do not consume the real rider's reminders.
function emphasizeSoundTip(test?: boolean) {
  const tipKey = "metto.ride.soundTip.v1" + (test ? ".demo" : "");
  try {
    const stored = Number(localStorage.getItem(tipKey) ?? 0);
    const count = Number.isSafeInteger(stored) && stored >= 0 ? stored : 0;
    if (count >= 3) return false;
    localStorage.setItem(tipKey, String(count + 1));
  } catch { /* Without storage, favor the clearer reminder. */ }
  return true;
}

function chime(cue: RideCue, audio?: AudioContext) {
  // A suspended/interrupted context can accept a source without playing it.
  // Never mute the OS notification on the strength of a queued sound.
  if (!audio || audio.state !== "running") return false;
  try {
    const samples = renderChime(cue);
    const buffer = audio.createBuffer(1, samples.length, CHIME_RATE);
    buffer.getChannelData(0).set(samples);
    const sound = audio.createBufferSource();
    sound.buffer = buffer;
    sound.connect(audio.destination);
    sound.start();
    return true;
  } catch { return false; }
}

async function notify(message: Message, sounded: boolean) {
  if (notificationAccess() !== "granted") return;
  try {
    const options = { body: message.body, tag: "metto-ride", ...rideNotificationAttention(sounded), ...RIDE_NOTIFICATION_ICONS,
      lang: message.fa ? "fa" : "en", dir: message.fa ? "rtl" as const : "ltr" as const, data: { ride: true } };
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.active) await reg.showNotification(message.title, options);
    else new Notification(message.title, options);
  } catch { /* The in-app alert stays available even if the OS refuses. */ }
}

// Presentation only: never drive delivery from this estimate. Refresh at a
// modest rate and on return to the foreground, without announcing a timer.
function NextAlertEstimate({ at, fa }: { at: number; fa: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const interval = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const minutes = Math.max(0, Math.ceil((at - now) / 60_000));
  const number = minutes.toLocaleString(fa ? "fa-IR" : "en-US");
  const label = minutes <= 1
    ? fa ? "کمتر از یک دقیقه" : "Under 1 min"
    : fa ? `حدود ${number} دقیقه` : `In ~${number} min`;
  return <span aria-live="off" className="inline-flex max-w-full items-center gap-1 rounded-lg bg-primary-wash px-2 py-0.5 text-[11px] font-semibold leading-5 text-foreground sm:px-3 sm:py-1 sm:text-sm">
    <Clock3 aria-hidden="true" className="size-3.5 shrink-0 text-primary" />{label}
  </span>;
}

export function RidePlayer() {
  const pathname = usePathname();
  const [message, show] = useState<Message | null>(null);
  const [soundTipEmphasized, setSoundTipEmphasized] = useState(false);
  const [access, setAccess] = useState<"quiet" | "asking" | "connecting" | "in-app" | "online" | "fallback">("quiet");
  useEffect(() => {
    let timer = 0;
    let audio: AudioContext | undefined;
    let session: ActiveRide | undefined;
    let transferShownUntil = 0;
    function save() {
      try {
        if (session) sessionStorage.setItem(key, JSON.stringify(session));
        else sessionStorage.removeItem(key);
      } catch { /* Continue in memory. */ }
      document.documentElement.dataset.mettoRide = session ? "on" : "off";
      window.dispatchEvent(new Event("metto:ride-state"));
    }
    function stop() {
      clearTimeout(timer);
      if (session?.pushId) void cancelPush(session.pushId);
      session = undefined;
      transferShownUntil = 0;
      setAccess("quiet");
      setSoundTipEmphasized(false);
      save();
      show(null);
      void audio?.close().catch(() => {});
      audio = undefined;
    }
    function tick() {
      clearTimeout(timer);
      if (!session) return;
      const { stops, lang, started, test } = session;
      const fa = lang === "fa";
      const elapsed = (Date.now() - started) / 1000;
      // Do not play stale instructions when a suspended browser returns.
      while (session.index < stops.length && elapsed >= stops[session.index].seconds) session.index++;
      const i = session.index;
      if (!stops[i] || elapsed < -30) return stop();
      const delay = (alertDelay(stops, i) - elapsed) * 1000;
      if (delay > 0) {
        const remaining = transferShownUntil - Date.now();
        if (remaining > 0) {
          timer = window.setTimeout(tick, Math.min(delay, remaining));
          return;
        }
        const title = test ? (fa ? "آزمایش هشدار" : "Testing alert")
          : (fa ? "هشدار سفر فعال است" : "Ride alerts on");
        const body = test ? (fa ? "۱۰ ثانیه صبر کنید." : "Wait 10 seconds.")
          : (fa ? "هشدار بعدی · " : "Next alert · ") + stops[i].station;
        show({ title, body, fa, finished: false, kind: "waiting",
          ...(test ? {} : { nextStation: stops[i].station, nextAlertAt: started + alertDelay(stops, i) * 1000 }) });
        timer = window.setTimeout(tick, delay);
        save();
        return;
      }
      const finished = i === stops.length - 1;
      const next: Message = { ...describeStop(stops[i], lang, test), fa, finished,
        kind: stops[i].line ? "transfer" : "destination" };
      const { pushId } = session;
      session.index++;
      if (finished) session = undefined;
      save();
      show(next);
      // Count only a foreground reminder presented by the web app. Do not
      // infer delivery from a scheduled push or a native alarm.
      if (!test && document.visibilityState === "visible") trackAnalytics("alert_shown");
      // A sample transfer is also the last event in its plan.
      const ring = () => {
        const audible = document.visibilityState === "visible";
        void notify(next, audible && chime(stops[i].line ? "transfer" : "destination", audio));
      };
      if (!pushId) ring();
      else {
        // The worker may already have alerted the rider while the page slept.
        // A storage failure must not silence a working local timer.
        void takeNotice(pushId, i).then(notice => {
          if (notice && notice.until > Date.now()) ring();
        }).catch(ring);
      }
      if (finished) {
        timer = window.setTimeout(stop, 45000);
      } else {
        transferShownUntil = Date.now() + 45000;
        const untilNext = (alertDelay(stops, i + 1) - elapsed) * 1000;
        timer = window.setTimeout(tick, Math.min(45000, Math.max(1, untilNext)));
      }
    }
    function start(event: Event) {
      const { plan, option } = (event as CustomEvent<{ plan: RidePlan; option?: PushOption }>).detail;
      stop();
      try {
        audio = new AudioContext();
        void audio.resume().catch(() => {});
      } catch { /* Visual and OS alerts still work. */ }
      session = { ...plan, started: Date.now(), index: 0 };
      // This event is dispatched synchronously by the confirmation button.
      // Keep the gesture for the API and start the timer even if a browser
      // leaves its quiet permission prompt unanswered.
      const ride = session;
      const permission = notificationAccess();
      if (option) {
        // The permission guide is only for an actual permission prompt, not
        // for an already-authorized subscription or the scheduler request.
        setAccess(permission === "granted" ? "connecting" : "asking");
        const fallback = () => {
          if (session === ride) setAccess(notificationAccess() === "granted" ? "fallback" : "in-app");
        };
        try {
          void subscribe(option).then(sub => {
            if (session === ride) setAccess("connecting");
            return schedulePush(ride, sub, () => session === ride);
          })
            .then(armed => {
              if (!armed) return fallback();
              if (session === ride) {
                ride.soundTipEmphasized = emphasizeSoundTip(ride.test);
                setSoundTipEmphasized(ride.soundTipEmphasized);
                save();
                setAccess("online");
              }
            }).catch(fallback);
        } catch { fallback(); }
      } else if (permission === "default") {
        setAccess("asking");
        const resolved = (value: NotificationPermission) => {
          if (session === ride) setAccess(value === "granted" ? "quiet" : "in-app");
        };
        try {
          void Notification.requestPermission().then(resolved, () => resolved("denied"));
        } catch { resolved("denied"); }
      } else if (permission !== "granted") setAccess("in-app");
      tick();
    }
    function resume() {
      if (document.visibilityState === "visible" && session) {
        if (audio?.state === "suspended") void audio.resume().catch(() => {});
        tick();
      }
    }
    // A full offline tab navigation creates a fresh document. Restore audio
    // on the next user gesture if the browser needs permission again.
    function unlock() {
      if (!session || audio?.state === "running") return;
      try {
        audio ??= new AudioContext();
        void audio.resume().catch(() => {});
      } catch { /* OS and visual alerts remain available. */ }
    }
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    window.addEventListener("metto:ride", start);
    window.addEventListener("metto:stop-ride", stop);
    document.addEventListener("visibilitychange", resume);
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.stops) && Number.isFinite(parsed.started) &&
            Number.isInteger(parsed.index) && parsed.index >= 0 && parsed.index < parsed.stops.length &&
            parsed.stops.every((stop: RidePlan["stops"][number]) => Number.isFinite(stop.seconds) && typeof stop.station === "string")) {
          session = parsed;
          if (parsed.pushId) {
            setSoundTipEmphasized(parsed.soundTipEmphasized === true);
            setAccess("online");
          }
          tick();
        } else stop();
      }
    } catch { stop(); }
    // Enable controls only once the click handler is listening, so audio
    // and permission requests still run inside the original user gesture.
    if (!session) {
      document.documentElement.dataset.mettoRide = "off";
      window.dispatchEvent(new Event("metto:ride-state"));
    }
    return () => {
      delete document.documentElement.dataset.mettoRide;
      clearTimeout(timer);
      void audio?.close().catch(() => {});
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("metto:ride", start);
      window.removeEventListener("metto:stop-ride", stop);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  if (!message) return null;
  const action = message.finished ? (message.fa ? "بستن" : "Dismiss") : (message.fa ? "پایان سفر" : "End ride");
  const waiting = message.kind === "waiting";
  const Icon = waiting ? TrainFront : message.kind === "transfer" ? ArrowLeftRight : MapPin;
  // Only the waiting presentation changes. Keep the mounted scheduler,
  // permission guidance and time-critical transfer/arrival messages intact.
  const compact = waiting && viewFromPath(pathname ?? "/route") !== "route" &&
    access !== "asking" && access !== "connecting";
  const copy = STRINGS[message.fa ? "fa" : "en"];
  const highlighted = access === "online" && soundTipEmphasized;
  const AccessIcon = access === "online" || access === "connecting" ? Wifi : access === "fallback" ? BellRing : Smartphone;
  const accessText = access === "connecting"
    ? message.fa ? "در حال فعال‌سازی هشدار پس‌زمینه…" : "Setting up background alerts…"
    : access === "online"
    ? compact ? (message.fa ? "هشدار در پس‌زمینه با اینترنت." : "Background alerts with internet.") : copy.rideOnlineActive
    : access === "fallback"
      ? message.fa ? "هشدار پس‌زمینه فعال نشد. متو باز و صفحه روشن بماند." : "Background alerts unavailable. Keep Metto visible and the screen on."
      : access === "in-app"
        ? message.fa ? "فقط در متو. صفحه روشن بماند." : "In-app alerts only. Keep the screen on."
        : message.fa ? "متو باز و صفحه روشن بماند." : "Keep Metto visible and the screen on.";
  return <aside data-testid="ride-status" data-ride-layout={compact ? "compact" : "full"} dir={message.fa ? "rtl" : "ltr"} lang={message.fa ? "fa" : "en"}
    className={`shrink-0 border-b border-border bg-background px-2.5 sm:px-4 ${compact ? "py-1" : "py-2"}`}>
    <div className={`mx-auto w-full max-w-2xl overflow-hidden border bg-card ${compact ? "rounded-xl" : "rounded-2xl"} ${waiting ? "border-primary/20" : "border-primary/40"}`}>
      <div className={`flex items-center px-2.5 ${compact ? "gap-2 py-0.5" : "gap-2.5 py-2 sm:gap-3 sm:px-4 sm:py-3"}`}>
        <span className={`flex shrink-0 items-center justify-center bg-primary-wash text-primary ${compact ? "size-7 rounded-lg" : "size-10 rounded-xl"}`}>
          <Icon aria-hidden="true" className={compact ? "size-4" : "size-5"} strokeWidth={2} />
        </span>
        <div className={`min-w-0 flex-1 ${compact ? "flex flex-wrap items-center gap-x-2 gap-y-0.5" : "sm:flex sm:items-center sm:gap-4"}`}>
          <div className="min-w-0 flex-1" role={message.finished ? "alert" : "status"} aria-atomic="true">
            <div className={compact && message.nextStation ? "sr-only" : "flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-foreground"}>
              {waiting && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-emerald-600 dark:bg-emerald-400" />}
              <strong className={waiting ? "text-xs font-semibold leading-5" : "text-sm font-bold leading-5"}>{message.title}</strong>
            </div>
            {message.nextStation ? <p className={`flex flex-wrap items-baseline gap-x-1.5 ${compact ? "leading-5" : "leading-6"}`}>
              <span className="text-xs text-muted-foreground">{message.fa ? "هشدار بعدی · " : "Next alert · "}</span>
              <strong className={`break-words font-bold ${compact ? "text-sm" : "text-base"}`} style={compact ? { overflowWrap: "anywhere" } : undefined}>{message.nextStation}</strong>
            </p> : <p className={`break-words ${waiting ? "text-sm font-medium" : "text-xs"} leading-5`}>{message.body}</p>}
          </div>
          {message.nextAlertAt !== undefined && <NextAlertEstimate key={message.nextAlertAt} at={message.nextAlertAt} fa={message.fa} />}
        </div>
        <button type="button" aria-label={action}
          className={`inline-flex min-h-11 shrink-0 items-center justify-center text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${message.finished ? "size-11 self-start rounded-full" : "gap-1 rounded-xl border border-border px-2 text-xs font-medium sm:px-3"}`}
          onClick={() => window.dispatchEvent(new Event("metto:stop-ride"))}>
          <X aria-hidden="true" className={message.finished ? "size-5" : "size-4"} />{!message.finished && action}
        </button>
      </div>
      {!message.finished && access === "asking" && <div role="status" className="mx-auto max-w-md border-t border-border px-3 py-2 sm:px-4">
        <RidePermissionGuide fa={message.fa} />
      </div>}
      {!message.finished && access !== "asking" && <div role="status" data-testid="ride-delivery-guidance" data-emphasized={highlighted}
        className={`flex items-start gap-1.5 border-t border-border px-3 text-[11px] leading-4 sm:px-4 sm:text-xs sm:leading-5 ${highlighted ? "bg-primary-wash text-foreground" : "bg-muted/35 text-muted-foreground"} ${compact ? "py-0.5" : highlighted ? "py-2" : "py-1.5"}`}>
        <AccessIcon aria-hidden="true" className={`mt-0.5 size-3.5 shrink-0 ${highlighted ? "text-primary" : ""}`} />
        <p className="min-w-0">{accessText}{access === "online" && <>{" "}<span className={highlighted ? "font-bold" : undefined}>{STRINGS[message.fa ? "fa" : "en"].rideOnlineSound}</span></>}</p>
      </div>}
    </div>
  </aside>;
}
