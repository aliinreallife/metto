let lastCheck = 0;
const CHECK_KEY = "metto.worker.lastCheck";

/** Silent, throttled update checks after returning from an offline session.
 * Never skip waiting or reload: close old clients before activation. */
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
      if (reg?.active && !reg.installing && !reg.waiting) return reg.update();
    }).catch(() => {});
  };
  window.addEventListener("online", check);
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  return () => {
    window.removeEventListener("online", check);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pageshow", check);
  };
}
