"use client";

import { viewDocumentTitle } from "@/lib/seo-metadata";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { NearbyTab } from "@/components/nearby-tab";
import { useMetro } from "@/app/providers";
import { navigateLocalFirst } from "@/lib/offline/guide-navigation";

export function NearbyPage() {
  const router = useRouter();
  const { lang } = useMetro();
  const isFa = lang === "fa";

  useEffect(() => {
    document.title = viewDocumentTitle("tehran", "nearby", lang);
  }, [lang]);

  return (
    <div className="flex size-full flex-col bg-background text-foreground">
      <h1 className="sr-only">
        {isFa ? "نزدیک‌ترین ایستگاه مترو به من" : "Nearest metro station"}
      </h1>
      <div className="relative min-h-0 flex-1">
        <NearbyTab
          lang={lang}
          onSetDest={(id) => navigateLocalFirst(`/route?${new URLSearchParams({ to: id, lang })}`, target => router.push(target))}
        />
      </div>
    </div>
  );
}
