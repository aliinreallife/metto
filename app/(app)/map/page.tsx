import type { Metadata } from "next";
import { viewMetadata } from "@/lib/seo-metadata";
import { ViewFallback } from "@/components/seo-view-shell";
import { Suspense } from "react";
import { MapPage } from "./client";

export const metadata: Metadata = viewMetadata("tehran", "map");

export default function MapRoute() {
  return (
    <>
      <h1 className="sr-only">نقشه مترو تهران</h1>
      <p className="sr-only">
        نقشه آنلاین خطوط و ایستگاه‌های مترو تهران؛ ایستگاه را بررسی کن و مستقیم وارد مسیریابی شو.
      </p>
      <Suspense fallback={<ViewFallback city="tehran" view="map" includeHeading={false} />}>
        <MapPage />
      </Suspense>
    </>
  );
}
