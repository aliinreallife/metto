"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { getConnectivitySnapshot } from "@/lib/offline/connectivity-store";
import { shouldInterceptOfflineNav } from "@/lib/offline/use-connectivity";
import { isGuideDocumentPath } from "@/lib/offline/document-fallback";
import { guideDirectoryFallback, hasActiveGuideDocument } from "@/lib/offline/guide-navigation";

/** Public guide anchors are crawlable; an installed, revision-matched
 * guide is local-first even when navigator.onLine is true. If unavailable,
 * retain online Next navigation and older-install offline fallbacks. */
export function GuideLink({ href, onOfflineFallback, ...props }: Omit<ComponentProps<typeof Link>, "href" | "onClick" | "prefetch"> & {
  href: string;
  onOfflineFallback?: () => void;
}) {
  const router = useRouter();
  return <Link {...props} href={href} prefetch={false} onClick={event => {
    if (event.defaultPrevented || !shouldInterceptOfflineNav({
      button: event.button, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
      shiftKey: event.shiftKey, altKey: event.altKey, target: event.currentTarget.target,
    })) return;
    const target = event.currentTarget.href;
    const path = new URL(target).pathname;
    if (!isGuideDocumentPath(path)) {
      if (navigator.onLine !== false && getConnectivitySnapshot().state === "online") return;
      event.preventDefault();
      window.location.assign(target);
      return;
    }
    // Initial non-installed online use retains the ordinary client route.
    if (!navigator.serviceWorker?.controller && navigator.onLine !== false &&
        getConnectivitySnapshot().state !== "offline") return;
    event.preventDefault();
    void hasActiveGuideDocument(target).then(ready => {
      if (ready) {
        window.location.assign(target);
      } else if (navigator.onLine !== false && getConnectivitySnapshot().state !== "offline") {
        router.push(href);
      } else if (onOfflineFallback) {
        onOfflineFallback();
      } else {
        window.location.assign(guideDirectoryFallback(target));
      }
    });
  }} />;
}
