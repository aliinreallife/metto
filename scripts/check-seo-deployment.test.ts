import { describe, expect, it, vi } from "vitest";
import sitemap from "../app/sitemap";
import { checkSeoDeployment } from "./check-seo-deployment.mjs";

const live = "https://metto.ir";
const local = "http://localhost:3000";
const current = sitemap().map(entry => entry.url);
const xml = (urls: string[]) => `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${urls.map(url => `<url><loc>${url}</loc></url>`).join("\n")}
</urlset>`;
const robots = `User-Agent: *\nAllow: /\n\nSitemap: ${live}/sitemap.xml\n`;

function fixture(overrides: Record<string, string | Response> = {}, preview = false) {
  return vi.fn<typeof fetch>(async input => {
    const { pathname } = new URL(String(input));
    const override = overrides[pathname];
    if (override instanceof Response) return override;
    if (override !== undefined) return new Response(override);
    if (pathname === "/robots.txt") return new Response(robots);
    if (pathname === "/sitemap.xml") return new Response(xml(current));
    const canonical = pathname.replace(/^\/tehran\/(route|nearby|map|stations)$/, "/$1");
    const href = canonical === "/" ? live : live + canonical;
    return new Response(`<head><link href='${href}' rel="canonical"/></head>`, {
      headers: preview ? { "x-robots-tag": "noindex" } : {},
    });
  });
}

describe("SEO deployment smoke check", () => {
  it("accepts the real release inventory on localhost without following its production links", async () => {
    const request = fixture({}, true);
    const result = await checkSeoDeployment(local, request);
    expect(result).toEqual({ sitemapCount: current.length, pageCount: 14, errors: [] });
    expect(request).toHaveBeenCalledTimes(16);
    for (const [url, init] of request.mock.calls) {
      expect(new URL(String(url)).origin).toBe(local);
      expect(init).toMatchObject({ redirect: "manual", credentials: "omit" });
    }
  });

  it("reports the stale 25-URL sitemap, duplicate alias, wrong canonical and missing guides together", async () => {
    const old = current.filter(url => !url.includes("/lines/") && !url.includes("/stations/") &&
      !url.includes("/tabriz")).concat(["route", "map", "nearby", "stations"].map(tab => `${live}/tehran/${tab}`));
    const { errors, sitemapCount } = await checkSeoDeployment(live, fixture({
      "/sitemap.xml": xml(old),
      "/tehran/route": `<link rel="canonical" href="${live}/tehran/route">`,
      "/tehran/stations/mohammadshahr": new Response("", { status: 404 }),
    }));
    expect(sitemapCount).toBe(25);
    expect(errors).toEqual(expect.arrayContaining([
      expect.stringContaining("only 25"), expect.stringContaining("remove alias /tehran/route"),
      expect.stringContaining("missing /tabriz"), expect.stringContaining("missing /tehran/lines/1"),
      expect.stringContaining("/tehran/route: expected exactly one canonical pointing to https://metto.ir/route"),
      expect.stringContaining("/tehran/stations/mohammadshahr: HTTP 404"),
    ]));
  });

  it("flags crawler blocks, wrong origins, duplicates, redirected pages and non-indexable production", async () => {
    const { errors } = await checkSeoDeployment(live, fixture({
      "/robots.txt": "User-agent: *\nDisallow: /\nSitemap: https://wrong.invalid/sitemap.xml",
      "/sitemap.xml": xml([...current, live + "/map", "https://wrong.invalid/foo"]),
      "/map": Response.redirect("https://wrong.invalid/map"),
      "/route": `<link rel="canonical" href="${live}/route"><link rel="canonical" href="${live}/route">`,
      "/stations": `<meta name="robots" content="noindex"><link rel="canonical" href="${live}/stations">`,
    }, true));
    expect(errors).toEqual(expect.arrayContaining([
      expect.stringContaining("disallowed"), expect.stringContaining("missing Sitemap:"),
      expect.stringContaining("duplicate /map"), expect.stringContaining("expected only clean"),
      expect.stringContaining("/map: HTTP 302"), expect.stringContaining("/route: expected exactly one"),
      "/stations: noindex", "/nearby: noindex",
    ]));
  });

  it.each(["http://metto.ir", "https://user:pass@metto.ir", "https://metto.ir/route", "https://metto.ir/?secret=x"])(
    "rejects unsafe or ambiguous origins before any request: %s", async base => {
      const request = fixture();
      await expect(checkSeoDeployment(base, request)).rejects.toThrow(/trusted HTTPS origin/);
      expect(request).not.toHaveBeenCalled();
    },
  );
});
