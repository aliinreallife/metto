"use client";

import { useEffect, useState } from "react";

/** Do not reload a live journey on controllerchange. First install is not
 * an update. A subsequent controller change offers an opt-in reload; normal
 * full-document navigation already opens the active version. */
export function useAppUpdate() {
  const [available, setAvailable] = useState(false);
  const [revision, setRevision] = useState<string | null>(null);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    let previous = sw.controller;
    let disposed = false;
    let sequence = 0;
    const readRevision = (worker: ServiceWorker | null) => {
      if (!worker) return;
      const id = ++sequence;
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => channel.port1.close(), 2000);
      channel.port1.onmessage = event => {
        window.clearTimeout(timer);
        channel.port1.close();
        if (!disposed && id === sequence) {
          const value = event.data?.revision;
          setRevision(typeof value === "string" ? value : null);
        }
      };
      try {
        worker.postMessage({ type: "METTO_APP_VERSION" }, [channel.port2]);
      } catch {
        window.clearTimeout(timer);
        channel.port1.close();
      }
    };
    const changed = () => {
      const next = sw.controller;
      if (previous && next && previous !== next) setAvailable(true);
      previous = next;
      readRevision(next);
    };
    readRevision(previous);
    sw.addEventListener("controllerchange", changed);
    return () => {
      disposed = true;
      sw.removeEventListener("controllerchange", changed);
    };
  }, []);
  return { available, revision };
}
