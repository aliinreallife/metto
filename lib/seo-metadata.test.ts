import { describe, expect, it } from "vitest";
import { CITIES } from "./cities";
import { canonicalViewPath, getViewSeo, viewDocumentTitle, viewMetadata } from "./seo-metadata";

describe("view metadata", () => {
  const views = ["route", "map", "stations", "nearby"] as const;
  it("uses canonical root tabs for Tehran and city-specific paths elsewhere", () => {
    for (const city of CITIES) for (const view of views) {
      const expected = city.slug === "tehran" ? `/${view}` : `/${city.slug}/${view}`;
      expect(canonicalViewPath(city.slug, view)).toBe(expected);
      expect(viewMetadata(city.slug, view).alternates?.canonical).toBe(expected);
    }
  });
  it("keeps distinct titles and matching server/client metadata", () => {
    const titles = CITIES.flatMap(city => views.map(view => {
      const seo = getViewSeo(city.slug, view);
      expect(viewDocumentTitle(city.slug, view, "fa")).toBe(seo.title + " | متو");
      expect(viewMetadata(city.slug, view).title).toBe(seo.title);
      expect(seo.description).toBeTruthy();
      return seo.title;
    }));
    expect(new Set(titles).size).toBe(titles.length);
  });
  it("targets travel duration without making unsupported Mashhad timing claims", () => {
    expect(getViewSeo("tehran", "route").title).toContain("محاسبه زمان سفر");
    expect(getViewSeo("mashhad", "route").title).not.toMatch(/زمان|قطار بعدی/);
    expect(getViewSeo("mashhad", "route").description).toContain("هنوز در دسترس نیست");
  });
});
