import type { Metadata } from "next";
import AppLayout from "../../(app)/layout";
import { CityExplorer } from "@/components/city-explorer";
export const metadata: Metadata = { title: "نزدیک‌ترین ایستگاه مترو در شهرهای ایران", description: "نزدیک‌ترین ایستگاه مترو را با موقعیت مکانی یا انتخاب ایستگاه در شهرهای تحت پوشش متو پیدا کن.", alternates: { canonical: "/cities/nearby" } };
export default function GlobalNearby() { return <AppLayout ssrContent><CityExplorer city="all" view="nearby" /></AppLayout>; }
