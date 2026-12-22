import { getConnectivitySnapshot } from "./connectivity-store";
import { isGuideDocumentPath, isLocalAppDocumentPath } from "./document-fallback";

/** A waiting worker may have downloaded a new guide while the old worker
 * still controls this tab. Only the active controller can confirm support. */
export async function hasActiveLocalDocument(href: string): Promise<boolean> {
  const url = new URL(href, window.location.origin);
  if (url.origin !== window.location.origin) return false;
  const pathname = url.pathname;
  if ((!isGuideDocumentPath(pathname) && !isLocalAppDocumentPath(pathname)) || !navigator.serviceWorker?.controller) return false;
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = (ready: boolean) => {
      window.clearTimeout(timer);
      channel.port1.close();
      resolve(ready);
    };
    // A suspended Android worker may need time to wake. A slow response
    // is not proof that the guide is absent. Only the timeout path waits;
    // a responsive worker still returns immediately.
    const timer = window.setTimeout(() => finish(false), 1500);
    channel.port1.onmessage = event => finish(event.data?.ready === true);
    try {
      navigator.serviceWorker.controller!.postMessage({ type: "METTO_GUIDE_READY", pathname }, [channel.port2]);
    } catch { finish(false); }
  });
}

export function guideDirectoryFallback(href: string): string {
  const url = new URL(href, window.location.origin);
  const city = url.pathname.split("/")[1];
  const lang = url.searchParams.get("lang");
  return (city === "tehran" ? "/stations" : `/${city}/stations`) + (lang ? `?lang=${encodeURIComponent(lang)}` : "");
}

/** Explicit in-app navigation, independent of the reachability probe when
 * the active worker confirms the exact local document. Preserve native
 * browser semantics at the caller for modifier clicks and new tabs. */
export function navigateLocalFirst(href: string, push: (href: string) => void, offlineFallback?: () => void): void {
  const navigateUncached = () => {
    const state = getConnectivitySnapshot().state;
    if (navigator.onLine === false || state === "offline") {
      if (offlineFallback) offlineFallback();
      else window.location.assign(href);
    } else if (state === "checking") {
      // An unverified connection is not an offline failure. Allow the
      // browser to navigate to the actual requested page on a first visit.
      window.location.assign(href);
    } else push(href);
  };
  if (!navigator.serviceWorker?.controller) {
    navigateUncached();
    return;
  }
  void hasActiveLocalDocument(href).then(ready => {
    if (ready) window.location.assign(href);
    else navigateUncached();
  });
}
