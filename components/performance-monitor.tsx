"use client";

import { SpeedInsights } from "@vercel/speed-insights/next";
import { publicPageUrl } from "@/lib/performance-url";

// Preserve the existing 10% sample. A shared trip may contain coordinates,
// place labels and requested times. Only the public page path is needed.
export function PerformanceMonitor() {
  return <SpeedInsights sampleRate={0.1} beforeSend={event => {
    const url = publicPageUrl(event.url);
    return url ? { ...event, url } : null;
  }} />;
}
