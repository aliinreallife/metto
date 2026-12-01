"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, WifiOff, X } from "lucide-react";
import { useOfflineReadiness } from "@/lib/offline/use-offline-readiness";
import { useConnectivity } from "@/lib/offline/use-connectivity";
import { useHolidayData } from "@/lib/holidays/use-holiday-data";
import { ensurePersistentStorage } from "@/lib/offline/storage";
import { scheduleRegistrationDiagnostic } from "@/lib/offline/sw-registration-diagnostic";
import { STRINGS, type Lang } from "@/lib/i18n";
import type { useAppUpdate } from "@/lib/offline/use-app-update";
import { cn } from "@/lib/utils";

declare global {
  interface Window {
    __mettoOffline?: Record<string, unknown>;
  }
}

/**
 * Offline status shell. Offline caching runs silently in the background:
 * normal online usage shows NO preparation/readiness text. Readiness
 * transitions are logged to the console (and mirrored to
 * `window.__mettoOffline`) for debugging and Playwright.
 *
 * Visible UI appears only when the user must act:
 * - offline with core data missing (one online visit needed);
 * - a genuinely new holiday dataset was just installed (one-time notice).
 *
 * A new controller never reloads an existing document automatically.
 * Offer a small optional refresh action only once the update is active.
 */
export function OfflineStatus({ lang, update }: { lang: Lang; update: ReturnType<typeof useAppUpdate> }) {
  const isFa = lang === "fa";
  const readiness = useOfflineReadiness();
  const { justUpdated, dismissUpdateNotice } = useHolidayData();

  useEffect(() => {
    // Best-effort once per session; never prompts, never blocks.
    void ensurePersistentStorage();
    // Console-only registration probe (no UI): reports the real error if
    // the worker can never take control (e.g. redirected /sw.js).
    scheduleRegistrationDiagnostic();
  }, []);

  const {
    phase,
    online,
    swControlling,
    swWaiting,
    scheduleLoaded,
    holidayLoaded,
    precacheReady,
    coreReady,
    readinessVerified,
  } = readiness;
  // Shared effective state (same singleton every consumer observes).
  const {
    state: connectivity,
    navigatorOnline,
    reachabilityVerified,
  } = useConnectivity();

  // Anti-flicker grace (≈1.75 s) for the GLOBAL warning only: internal
  // connectivity transitions immediately, but the warning appears only if
  // still offline-incomplete after the grace. Recovery inside the window
  // means it never renders.
  const [warningArmed, setWarningArmed] = useState(false);
  // Disarm immediately when the phase changes (render-adjust so the warning
  // never flashes for a frame); the grace timer below re-arms if needed.
  const [prevPhase, setPrevPhase] = useState(phase);
  if (prevPhase !== phase) {
    setPrevPhase(phase);
    setWarningArmed(false);
  }
  useEffect(() => {
    if (phase !== "offline-incomplete") return;
    const timer = window.setTimeout(() => setWarningArmed(true), 1750);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Debug-only transition log: fires only when a meaningful value changes,
  // never on every render. Distinguishes link state (navigatorOnline)
  // from effective reachability (connectivity) — the VPN case reads
  // navigatorOnline: true with connectivity: "offline". readinessVerified
  // + coreReady expose the UNKNOWN-vs-MISSING gate: offline boot must show
  // {readinessVerified: false, coreReady: false, phase: "preparing"} and
  // transition straight to offline-ready with no offline-incomplete between.
  const lastLoggedRef = useRef<string>("");
  useEffect(() => {
    const snapshot = {
      state: phase,
      connectivity,
      navigatorOnline,
      reachabilityVerified,
      readinessVerified,
      coreReady,
      serviceWorkerControlled: swControlling,
      serviceWorkerWaiting: swWaiting,
      activeWorkerRevision: update.revision,
      updateAvailable: update.available,
      precacheReady,
      scheduleReady: scheduleLoaded,
      holidaysReady: holidayLoaded,
      online,
    };
    const key = JSON.stringify(snapshot);
    if (lastLoggedRef.current === key) return;
    lastLoggedRef.current = key;
    console.debug("[metto Offline]", snapshot);
    try {
      window.__mettoOffline = { ...snapshot, at: new Date().toISOString() };
    } catch {
      // Diagnostics must never break the app.
    }
  }, [phase, connectivity, navigatorOnline, reachabilityVerified, readinessVerified, coreReady, swControlling, precacheReady, scheduleLoaded, holidayLoaded, online, swWaiting, update.revision, update.available]);

  return (
    <div
      aria-live="polite"
      data-testid="offline-status"
      data-phase={phase}
      data-update-available={update.available ? "true" : "false"}
      className="z-10 flex flex-col items-stretch gap-1 px-4 pt-1 md:px-6"
    >
      {phase === "offline-incomplete" && warningArmed && (
        <StatusRow tone="warn">
          <WifiOff className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            {isFa
              ? "این دستگاه هنوز برای استفاده آفلاین آماده نشده است. برای دریافت اطلاعات لازم یک‌بار به اینترنت متصل شوید."
              : "Offline data hasn't finished downloading on this device. Connect to the Internet once to prepare metto for offline use."}
          </span>
        </StatusRow>
      )}

      <AppUpdateNotice lang={lang} available={update.available} />

      {justUpdated && (
        <StatusRow tone="ready">
          <CheckCircle2 className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {isFa
              ? "اطلاعات تعطیلات متو به‌روزرسانی شد."
              : "Holiday information has been updated."}
          </span>
          <button
            type="button"
            onClick={dismissUpdateNotice}
            aria-label={isFa ? "بستن" : "Dismiss"}
            className="shrink-0 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </StatusRow>
      )}
    </div>
  );
}

export function AppUpdateNotice({ lang, available }: { lang: Lang; available: boolean }) {
  if (!available) return null;
  const t = STRINGS[lang];
  return (
    <StatusRow tone="ready">
      <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">{t.appUpdateReady}</span>
      <button type="button" onClick={() => window.location.reload()}
        className="min-h-11 shrink-0 rounded-md px-2 font-bold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-current">
        {t.appUpdateRefresh}
      </button>
    </StatusRow>
  );
}

function StatusRow({
  tone,
  children,
}: {
  tone: "ready" | "warn";
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium md:text-xs",
        tone === "ready" &&
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
        tone === "warn" &&
          "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
      )}
    >
      {children}
    </div>
  );
}
