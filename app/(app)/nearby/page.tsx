import type { Metadata } from "next";
import { viewMetadata } from "@/lib/seo-metadata";
import { NearbyPage } from "./client";

export const metadata: Metadata = viewMetadata("tehran", "nearby");

export default function NearbyRoute() {
  return <NearbyPage />;
}
