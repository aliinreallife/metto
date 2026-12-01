"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { shouldInterceptOfflineNav } from "@/lib/offline/use-connectivity";
import { isGuideDocumentPath, isLocalAppDocumentPath } from "@/lib/offline/document-fallback";
import { guideDirectoryFallback, navigateLocalFirst } from "@/lib/offline/guide-navigation";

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
    const guide = isGuideDocumentPath(path);
    if (!guide && !isLocalAppDocumentPath(path)) return;
    event.preventDefault();
    navigateLocalFirst(target, () => router.push(href), guide ? onOfflineFallback ?? (() => window.location.assign(guideDirectoryFallback(target))) : undefined);
  }} />;
}
