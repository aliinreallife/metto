let lastCheck = 0;
const CHECK_KEY = "metto.worker.lastCheck";

/** Silent, throttled update checks after returning from an offline session.
 * The worker handles safe activation; this watcher never reloads a page. */
export function watchForAppUpdates(): () => void {
  if (!("serviceWorker" in navigator)) return () => {};
  const check = () => {
    if (!navigator.onLine || document.hidden) return;
    try { lastCheck = Math.max(lastCheck, Number(sessionStorage.getItem(CHECK_KEY)) || 0); } catch { /* optional storage */ }
    const now = Date.now();
    if (now >= lastCheck && now - lastCheck < 60_000) return;
    lastCheck = now;
    try { sessionStorage.setItem(CHECK_KEY, String(now)); } catch { /* optional storage */ }
    void navigator.serviceWorker.getRegistration().then(reg => {
      // A waiting version can itself be obsolete after another deployment.
      if (reg?.active && !reg.installing) return reg.update();
    }).catch(() => {});
  };
  // A hydrated PWA can mount after pageshow has already fired. Check on
  // launch too, without competing with initial rendering or activating a
  // waiting worker. The session throttle also applies across tab switches.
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
