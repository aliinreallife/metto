"use client";

import { SpeedInsights } from "@vercel/speed-insights/next";
import { analyticsAllowed, speedInsightPage, SPEED_INSIGHTS_SAMPLE_RATE } from "@/lib/analytics";

// Preserve the existing 10% sample. A shared trip may contain coordinates,
// place labels and requested times. Only the public page path is needed.
export function PerformanceMonitor() {
  return <SpeedInsights sampleRate={SPEED_INSIGHTS_SAMPLE_RATE} beforeSend={event => {
    const page = speedInsightPage(event.url, document.referrer, window.location.hostname, analyticsAllowed());
    return page ? { ...event, ...page } : null;
  }} />;
}
