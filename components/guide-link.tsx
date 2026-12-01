"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { getConnectivitySnapshot } from "@/lib/offline/connectivity-store";
import { shouldInterceptOfflineNav } from "@/lib/offline/use-connectivity";
import { isGuideDocumentPath } from "@/lib/offline/document-fallback";
import { guideDirectoryFallback, hasActiveGuideDocument } from "@/lib/offline/guide-navigation";

/** One crawlable anchor. Online, retain the root provider and loaded
 * timetable with Next navigation; offline, navigate the exact cached HTML.
 * No viewport prefetch of hundreds of station pages. */
export function GuideLink({ href, onOfflineFallback, ...props }: Omit<ComponentProps<typeof Link>, "href" | "onClick" | "prefetch"> & {
  href: string;
  onOfflineFallback?: () => void;
}) {
  return <Link {...props} href={href} prefetch={false} onClick={event => {
    if (event.defaultPrevented || !shouldInterceptOfflineNav({
      button: event.button, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
      shiftKey: event.shiftKey, altKey: event.altKey, target: event.currentTarget.target,
    })) return;
    const state = getConnectivitySnapshot().state;
    if (navigator.onLine !== false && state === "online") return;
    event.preventDefault();
    const target = event.currentTarget.href;
    // While the initial reachability probe is pending, a native navigation
    // works with both an online site and an already installed offline worker.
    if (navigator.onLine !== false && state === "checking") {
      window.location.assign(target);
      return;
    }
    if (!isGuideDocumentPath(new URL(target).pathname)) {
      window.location.assign(target);
      return;
    }
    void hasActiveGuideDocument(target).then(ready => {
      if (ready) window.location.assign(target);
      else if (onOfflineFallback) onOfflineFallback();
      else window.location.assign(guideDirectoryFallback(target));
    });
  }} />;
}
