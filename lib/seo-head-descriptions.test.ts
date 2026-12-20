import { describe, expect, it } from "vitest";
import { CITIES } from "./cities";
import { getViewSeo, viewMetadata } from "./seo-metadata";

describe("Tehran search and share descriptions", () => {
  it.each([
    {
      view: "map",
      shell: "نقشه آنلاین خطوط و ایستگاه‌های مترو تهران را ببین و از روی نقشه مسیر سفرت را پیدا کن.",
      intent: ["نقشه مترو تهران", "ایستگاه‌های تقاطعی", "امکانات"],
    },
    {
      view: "nearby",
      shell: "با موقعیت مکانی یا انتخاب ایستگاه، نزدیک‌ترین ایستگاه مترو تهران را پیدا کن و فاصله را ببین.",
      intent: ["نزدیک‌ترین ایستگاه‌های مترو تهران", "انتخاب دستی", "فاصله", "امکانات"],
    },
  ] as const)("keeps /$view copy out of the visible fallback", ({ view, shell, intent }) => {
    const head = viewMetadata("tehran", view);
    expect(getViewSeo("tehran", view).description).toBe(shell);
    for (const phrase of intent) expect(head.description).toContain(phrase);
    expect(head.openGraph?.description).toBe(head.description);
    expect(head.twitter?.description).toBe(head.description);
  });

  it("leaves route, stations and all other cities on their original descriptions", () => {
    for (const { slug } of CITIES) for (const view of ["route", "stations", "map", "nearby"] as const) {
      if (slug === "tehran" && (view === "map" || view === "nearby")) continue;
      const original = getViewSeo(slug, view).description;
      const head = viewMetadata(slug, view);
      expect(head.description).toBe(original);
      expect(head.openGraph?.description).toBe(original);
      expect(head.twitter?.description).toBe(original);
    }
  });
});
