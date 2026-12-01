let lastCheck = 0;

/** Silent, throttled update checks after returning from an offline session.
 * Never skip waiting or reload: close old clients before activation. */
export function watchForAppUpdates(): () => void {
  if (!("serviceWorker" in navigator)) return () => {};
  const check = () => {
    if (!navigator.onLine || document.hidden || Date.now() - lastCheck < 60_000) return;
    lastCheck = Date.now();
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
