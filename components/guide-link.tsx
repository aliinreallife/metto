"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { shouldInterceptOfflineNav } from "@/lib/offline/use-connectivity";
import { isGuideDocumentPath, isLocalAppDocumentPath } from "@/lib/offline/document-fallback";
import { navigateLocalFirst } from "@/lib/offline/guide-navigation";

/** Public guide anchors are crawlable; an already-cached document is
 * local-first even when navigator.onLine is true. Uncached online guide clicks
 * use a full document navigation so the active service worker caches visited
 * guides on demand; unvisited offline clicks invoke any caller-provided
 * in-page fallback (e.g. station detail modal or line filter) or fall through
 * to the service worker's explicit `/offline-guide` fallback page. */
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
    navigateLocalFirst(
      target,
      () => router.push(href),
      guide ? onOfflineFallback : undefined,
      { preferDocumentNavigation: guide },
    );
  }} />;
}
