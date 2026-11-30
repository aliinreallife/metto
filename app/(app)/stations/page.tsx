import type { Metadata } from "next";
import { viewMetadata } from "@/lib/seo-metadata";
import { StationsPage } from "./client";
import { networkLineSummaries } from "@/lib/network-line-summaries";

export const metadata: Metadata = viewMetadata("tehran", "stations");

export default function StationsRoute() {
  return <StationsPage networkLines={networkLineSummaries("tehran")} />;
}
