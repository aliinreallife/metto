"use client";

import { viewDocumentTitle } from "@/lib/seo-metadata";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { StationsTab } from "@/components/stations-tab";
import type { NetworkLineSummary } from "@/lib/line-seo";
import { useMetro } from "@/app/providers";
import { navigateLocalFirst } from "@/lib/offline/guide-navigation";

export function StationsPage({ networkLines }: { networkLines: NetworkLineSummary[] }) {
  const router = useRouter();
  const { lang } = useMetro();

  useEffect(() => {
    document.title = viewDocumentTitle("tehran", "stations", lang);
  }, [lang]);

  return (
    <div className="flex size-full flex-col bg-background text-foreground">
      <div data-station-scroll className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <StationsTab
          lang={lang}
          networkLines={networkLines}
          onSetDest={(id) => navigateLocalFirst(`/route?${new URLSearchParams({ to: id, lang })}`, target => router.push(target))}
        />
      </div>
    </div>
  );
}
