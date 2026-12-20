import type { Metadata } from "next";
import { viewMetadata } from "@/lib/seo-metadata";
import { ViewFallback } from "@/components/seo-view-shell";
import { Suspense } from "react";
import { MapPage } from "./client";

// The search-title experiment applies only to /map, not the regional alias.
const title = "نقشه مترو تهران | خطوط و ایستگاه‌های تقاطعی";
const faDocumentTitle = title + " | متو";
const baseMetadata = viewMetadata("tehran", "map");

export const metadata: Metadata = {
  ...baseMetadata,
  title,
  openGraph: { ...baseMetadata.openGraph, title: faDocumentTitle },
  twitter: { ...baseMetadata.twitter, title: faDocumentTitle },
};

export default function MapRoute() {
  return (
    <>
      <h1 className="sr-only">نقشه مترو تهران</h1>
      <p className="sr-only">
        نقشه آنلاین خطوط و ایستگاه‌های مترو تهران؛ ایستگاه را بررسی کن و مستقیم وارد مسیریابی شو.
      </p>
      <Suspense fallback={<ViewFallback city="tehran" view="map" includeHeading={false} />}>
        <MapPage faDocumentTitle={faDocumentTitle} />
      </Suspense>
    </>
  );
}
