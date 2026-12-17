import { describe, expect, it } from "vitest";
import { CITIES } from "./cities";
import { getViewSeo, viewMetadata } from "./seo-metadata";

describe("Tehran search and share descriptions", () => {
  it.each([
    {
      view: "route",
      shell: "مدت زمان سفر با مترو تهران را محاسبه کن؛ مبدأ و مقصد، تعویض خط، زمان تقریبی رسیدن و قطار بعدی را در متو ببین.",
      intent: ["محاسبه مدت زمان سفر با مترو تهران", "مبدأ و مقصد", "زمان تقریبی رسیدن به مقصد", "تعویض خط", "زمان حرکت قطار بعدی"],
    },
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
    expect(head.description).not.toBe(shell);
    for (const phrase of intent) expect(head.description).toContain(phrase);
    expect(head.openGraph?.description).toBe(head.description);
    expect(head.twitter?.description).toBe(head.description);
  });

  it("keeps the Tehran planner title, canonical and English fallback", () => {
    const head = viewMetadata("tehran", "route");
    expect(head.title).toBe("مسیریاب مترو تهران | محاسبه زمان سفر و قطار بعدی");
    expect(head.alternates?.canonical).toBe("/route");
    expect(head.openGraph?.url).toBe("https://metto.ir/route");
    expect(getViewSeo("tehran", "route", "en")).toEqual({
      title: "Tehran Metro Route Planner | Arrival Time & Next Train",
      description: "Plan a Tehran metro journey with estimated travel time, transfers and train departures.",
      canonical: "/route",
    });
  });

  it("leaves Tehran stations and all other cities on their original descriptions", () => {
    for (const { slug } of CITIES) for (const view of ["route", "stations", "map", "nearby"] as const) {
      if (slug === "tehran" && view !== "stations") continue;
      const original = getViewSeo(slug, view).description;
      const head = viewMetadata(slug, view);
      expect(head.description).toBe(original);
      expect(head.openGraph?.description).toBe(original);
      expect(head.twitter?.description).toBe(original);
    }
  });
});
