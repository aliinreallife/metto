let lastCheck = 0;

/** Persisted in localStorage so mobile app switches and cold relaunches share
 * the update-check cadence instead of hitting /sw.js (max-age=0) every minute. */
export const SW_UPDATE_CHECK_KEY = "metto.worker.lastCheck";
export const SW_UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

function readLastCheck(): number {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(SW_UPDATE_CHECK_KEY) : null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeLastCheck(now: number): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SW_UPDATE_CHECK_KEY, String(now));
    }
  } catch {
    /* optional storage */
  }
}

/** Silent, throttled update checks after returning from an offline session.
 * Never skip waiting or reload: close old clients before activation. */
export function watchForAppUpdates(): () => void {
  if (!("serviceWorker" in navigator)) return () => {};
  const check = () => {
    if (!navigator.onLine || document.hidden) return;
    lastCheck = Math.max(lastCheck, readLastCheck());
    const now = Date.now();
    if (now >= lastCheck && now - lastCheck < SW_UPDATE_CHECK_INTERVAL_MS) return;
    lastCheck = now;
    writeLastCheck(now);
    void navigator.serviceWorker.getRegistration().then(reg => {
      if (reg?.active && !reg.installing && !reg.waiting) return reg.update();
    }).catch(() => {});
  };
  // A hydrated PWA can mount after pageshow has already fired. Check on
  // launch too, without competing with initial rendering or activating a
  // waiting worker. The persisted throttle also applies across tab switches
  // and relaunches.
  const startup = window.setTimeout(check, 2000);
  window.addEventListener("online", check);
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  return () => {
    window.clearTimeout(startup);
    window.removeEventListener("online", check);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pageshow", check);
  };
}

/** Test-only: reset in-memory throttle state between tests. */
export function __resetAppUpdateCheckForTests(): void {
  lastCheck = 0;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(SW_UPDATE_CHECK_KEY);
    }
  } catch {
    /* optional storage */
  }
}
