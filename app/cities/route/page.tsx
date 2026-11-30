import type { Metadata } from "next";
import { Suspense } from "react";
import { AllCitiesFallback } from "@/components/seo-view-shell";
import AppLayout from "../../(app)/layout";
import { AllCityRoute } from "@/components/all-city-route";
export const metadata: Metadata = { title: "مسیریاب مترو شهرهای ایران", description: "مبدأ و مقصد را در یک شهر انتخاب کن و مسیر مترو و ایستگاه‌های تعویض خط را پیدا کن.", alternates: { canonical: "/cities/route" } };
export default function GlobalRoute() { return <AppLayout ssrContent><Suspense fallback={<AllCitiesFallback view="route" />}>
      <AllCityRoute />
    </Suspense></AppLayout>; }
