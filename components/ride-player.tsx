"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { notificationAccess, RidePermissionGuide } from "./ride-permission-guide";
import { CHIME_RATE, renderChime, type RideCue } from "@/lib/ride-chime";
import { alertDelay, describeStop, type RidePlan } from "@/lib/ride-alerts";
import { cancelPush, schedulePush, subscribe, type ActiveRide, type PushOption } from "@/lib/ride-push/browser";
import { takeNotice } from "@/lib/ride-push/inbox";

type Message = { title: string; body: string; fa: boolean; finished: boolean };
const key = "metto.ride.v1";

function chime(cue: RideCue, audio?: AudioContext) {
  // The first leg can be under two minutes. A new context may still be
  // resuming from the tap. Queue its tones now so it can play immediately.
  if (!audio || audio.state === "closed") return false;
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
    const options = { body: message.body, tag: "metto-ride", silent: sounded,
      lang: message.fa ? "fa" : "en", data: { ride: true } };
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.active) await reg.showNotification(message.title, options);
    else new Notification(message.title, options);
  } catch { /* The in-app alert stays available even if the OS refuses. */ }
}

export function RidePlayer() {
  const [message, show] = useState<Message | null>(null);
  const [access, setAccess] = useState<"quiet" | "asking" | "in-app" | "online" | "fallback">("quiet");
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
        show({ title, body, fa, finished: false });
        timer = window.setTimeout(tick, delay);
        save();
        return;
      }
      const finished = i === stops.length - 1;
      const next = { ...describeStop(stops[i], lang, test), fa, finished };
      const { pushId } = session;
      session.index++;
      if (finished) session = undefined;
      save();
      show(next);
      // A sample transfer is also the last event in its plan.
      const ring = () => {
        const audible = !pushId || document.visibilityState === "visible";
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
        setAccess("asking");
        const fallback = () => {
          if (session === ride) setAccess(notificationAccess() === "granted" ? "fallback" : "in-app");
        };
        try {
          void subscribe(option).then(sub => schedulePush(ride, sub, () => session === ride))
            .then(armed => {
              if (!armed) return fallback();
              if (session === ride) { save(); setAccess("online"); }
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
          if (parsed.pushId) setAccess("online");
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
  return <aside data-testid="ride-status" dir={message.fa ? "rtl" : "ltr"} className="shrink-0 border-b border-border bg-card px-4 py-2 text-sm">
    <div className="flex items-center justify-between gap-2">
      <div lang={message.fa ? "fa" : "en"} role={message.finished ? "alert" : "status"} aria-atomic="true">
        <strong>{message.title}</strong><p className="text-xs leading-5">{message.body}</p>
      </div>
      <button type="button" className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-border px-2 text-xs" onClick={() => window.dispatchEvent(new Event("metto:stop-ride"))}>
        <X aria-hidden="true" className="size-4" />{action}
      </button>
    </div>
    {!message.finished && access === "asking" && <div role="status" className="mx-auto mt-1 max-w-md">
      <RidePermissionGuide fa={message.fa} />
    </div>}
    {!message.finished && access === "online" && <p role="status" className="text-xs leading-5 text-foreground/80">
      {message.fa ? "پس‌زمینه با اینترنت · آفلاین، متو را باز نگه دارید." : "Background alerts need internet. Offline, keep Metto visible."}
    </p>}
    {!message.finished && access === "fallback" && <p role="status" className="text-xs leading-5 text-foreground/80">
      {message.fa ? "هشدار پس‌زمینه فعال نشد. متو باز و صفحه روشن بماند." : "Background alerts unavailable. Keep Metto visible and the screen on."}
    </p>}
    {!message.finished && access === "in-app" && <p role="status" className="text-xs leading-5 text-foreground/80">
      {message.fa ? "فقط در متو. صفحه روشن بماند." : "In-app alerts only. Keep the screen on."}
    </p>}
  </aside>;
}
