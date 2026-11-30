import type { Metadata } from "next";
import AppLayout from "../(app)/layout";
import { CityExplorer } from "@/components/city-explorer";
export const metadata: Metadata = { title: "ایستگاه‌های مترو در شهرهای ایران", description: "فهرست ایستگاه‌های مترو شهرهای ایران را جستجو کن و خطوط و اطلاعات هر ایستگاه را ببین.", alternates: { canonical: "/cities" } };
export default function AllCities() { return <AppLayout ssrContent><CityExplorer city="all" view="stations" /></AppLayout>; }
