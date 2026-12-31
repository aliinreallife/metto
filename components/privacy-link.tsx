"use client";

import Link from "next/link";
import type { ReactNode } from "react";

// The privacy document is precached so users can withdraw even offline.
// Use ordinary Next navigation online, and the cached full document offline.
export function PrivacyLink({ children, className }: { children: ReactNode; className?: string }) {
  return <Link href="/privacy" prefetch={false} className={className}
    onClick={event => {
      if (event.defaultPrevented || navigator.onLine !== false ||
          event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      window.location.assign(event.currentTarget.href);
    }}>{children}</Link>;
}
