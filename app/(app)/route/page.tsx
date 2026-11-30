import type { Metadata } from "next";
import { viewMetadata } from "@/lib/seo-metadata";
import { ViewFallback } from "@/components/seo-view-shell";
import { Suspense } from "react";
import { HomePage } from "./home-page";

export const metadata: Metadata = viewMetadata("tehran", "route");

export default function Page() {
  // Keep the planner statically prerendered; expose useful links while it hydrates.
  return (
    <>
      <h1 className="sr-only">مسیریاب مترو تهران با زمان رسیدن</h1>
      <p className="sr-only">
        مسیر مترو تهران را با زمان تقریبی رسیدن، تعویض خط و قطار بعدی پیدا کن.
      </p>
      <Suspense fallback={<ViewFallback city="tehran" view="route" includeHeading={false} />}>
        <HomePage />
      </Suspense>
    </>
  );
}
