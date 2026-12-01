import { isGuideDocumentPath } from "./document-fallback";

/** A waiting worker may have downloaded a new guide while the old worker
 * still controls this tab. Only the active controller can confirm support. */
export async function hasActiveGuideDocument(href: string): Promise<boolean> {
  const pathname = new URL(href, window.location.origin).pathname;
  if (!isGuideDocumentPath(pathname) || !navigator.serviceWorker?.controller) return false;
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = (ready: boolean) => {
      window.clearTimeout(timer);
      channel.port1.close();
      resolve(ready);
    };
    const timer = window.setTimeout(() => finish(false), 500);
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
