// Background schedule updates must not compete with every local page switch.
// The foreground bootstrap is unchanged and always uses last-known-good
// data first. This gate is only for opportunistic provider refreshes.
import { refreshScheduleData } from "../schedule-utils";

const KEY = "metto.schedule.lastRefreshAttempt";
const INTERVAL_MS = 60_000;
let lastAttempt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function queueBackgroundScheduleRefresh(): void {
  if (typeof window === "undefined" || navigator.onLine === false || timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    if (navigator.onLine === false || document.hidden) return;
    try { lastAttempt = Math.max(lastAttempt, Number(sessionStorage.getItem(KEY)) || 0); } catch { /* optional */ }
    const now = Date.now();
    if (now >= lastAttempt && now - lastAttempt < INTERVAL_MS) return;
    lastAttempt = now;
    try { sessionStorage.setItem(KEY, String(now)); } catch { /* optional */ }
    void refreshScheduleData();
  }, 1500);
}
