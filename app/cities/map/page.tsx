import type { Metadata } from "next";
import { Suspense } from "react";
import { AllCitiesFallback } from "@/components/seo-view-shell";
import AppLayout from "../../(app)/layout";
import { CityExplorer } from "@/components/city-explorer";
export const metadata: Metadata = { title: "نقشه مترو شهرهای ایران | خطوط و ایستگاه‌ها", description: "نقشه خطوط و ایستگاه‌های مترو شهرهای ایران را بررسی کن و شهر و ایستگاه مورد نظر را پیدا کن.", alternates: { canonical: "/cities/map" } };
export default function AllCitiesMap() { return <AppLayout ssrContent><Suspense fallback={<AllCitiesFallback view="map" />}>
      <h1 className="sr-only">نقشه مترو شهرهای ایران</h1><CityExplorer city="all" view="map" />
    </Suspense></AppLayout>; }
