import type { Metadata } from "next";
import { OfflineGuideFallback } from "@/components/offline-guide-fallback";

export const metadata: Metadata = {
  title: "راهنمای آفلاین",
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
};

export default function OfflineGuidePage() {
  return <OfflineGuideFallback />;
}
