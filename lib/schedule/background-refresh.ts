// Background schedule updates must not compete with every local page switch.
// The foreground bootstrap is unchanged and always uses last-known-good
// data first. This gate is only for opportunistic provider refreshes.
//
// Request discipline (Vercel CDN-request quota): matches the 6-hour persisted
// TTL used by holiday checks (`HOLIDAY_CHECK_TTL_MS`), so normal browsing and
// relaunches don't repeatedly poll `/metro-data-manifest.json`.
import { refreshScheduleData } from "../schedule-utils";

export const SCHEDULE_REFRESH_KEY = "metto.schedule.lastRefreshAttempt";
export const SCHEDULE_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;
let lastAttempt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function readLastAttempt(): number {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(SCHEDULE_REFRESH_KEY) : null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeLastAttempt(now: number): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SCHEDULE_REFRESH_KEY, String(now));
    }
  } catch {
    /* optional */
  }
}

export function queueBackgroundScheduleRefresh(): void {
  if (typeof window === "undefined" || navigator.onLine === false || timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    if (navigator.onLine === false || document.hidden) return;
    lastAttempt = Math.max(lastAttempt, readLastAttempt());
    const now = Date.now();
    if (now >= lastAttempt && now - lastAttempt < SCHEDULE_REFRESH_INTERVAL_MS) return;
    lastAttempt = now;
    writeLastAttempt(now);
    void refreshScheduleData();
  }, 1500);
}

/** Test-only: clear pending timer and persisted throttle state. */
export function __resetBackgroundScheduleRefreshForTests(): void {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  lastAttempt = 0;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(SCHEDULE_REFRESH_KEY);
    }
  } catch {
    /* optional */
  }
}
