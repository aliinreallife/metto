"use client";

import { SpeedInsights } from "@vercel/speed-insights/next";
import { analyticsAllowed, analyticsPublicUrl, analyticsReferrerSafe } from "@/lib/analytics";

// Preserve the existing 10% sample. A shared trip may contain coordinates,
// place labels and requested times. Only the public page path is needed.
export function PerformanceMonitor() {
  return <SpeedInsights sampleRate={0.1} beforeSend={event => {
    if (!analyticsAllowed() || !analyticsReferrerSafe(document.referrer)) return null;
    const url = analyticsPublicUrl(event.url);
    return url ? { ...event, url, route: new URL(url).pathname } : null;
  }} />;
}
