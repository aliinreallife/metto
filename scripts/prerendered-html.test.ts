import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  adapterPrecacheEntries,
  collectPrerenderedAppHtml,
  htmlRelPathToUrl,
  shouldPrecacheAppHtml,
} from "./prerendered-html.mjs";

const temps: string[] = [];

function makeTempDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "metto-prerender-test-"));
  temps.push(dir);
  return dir;
}

function writeHtml(root: string, rel: string, content = "<html>ok</html>") {
  const full = path.join(root, rel);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}

afterEach(() => {
  while (temps.length) {
    rmSync(temps.pop()!, { recursive: true, force: true });
  }
});

describe("prerendered HTML layout support", () => {
  it("normalizes HTML relative paths to canonical app URLs", () => {
    expect(htmlRelPathToUrl("index.html")).toBe("/");
    expect(htmlRelPathToUrl("route.html")).toBe("/route");
    expect(htmlRelPathToUrl("isfahan/stations.html")).toBe("/isfahan/stations");
    expect(htmlRelPathToUrl("cities/index.html")).toBe("/cities");
  });

  it("matches serwist.config.js exclusions for guides, Tehran aliases, and secondary pages", () => {
    expect(shouldPrecacheAppHtml("index.html")).toBe(true);
    expect(shouldPrecacheAppHtml("route.html")).toBe(true);
    expect(shouldPrecacheAppHtml("offline-guide.html")).toBe(true);
    expect(shouldPrecacheAppHtml("tehran.html")).toBe(true);
    expect(shouldPrecacheAppHtml("isfahan/stations.html")).toBe(true);
    expect(shouldPrecacheAppHtml("cities/nearby.html")).toBe(true);

    expect(shouldPrecacheAppHtml("_not-found.html")).toBe(false);
    expect(shouldPrecacheAppHtml("_global-error.html")).toBe(false);
    expect(shouldPrecacheAppHtml("privacy.html")).toBe(true);
    expect(shouldPrecacheAppHtml("rate.html")).toBe(false);
    expect(shouldPrecacheAppHtml("tehran/route.html")).toBe(false);
    expect(shouldPrecacheAppHtml("tehran/map.html")).toBe(false);
    expect(shouldPrecacheAppHtml("tehran/stations.html")).toBe(false);
    expect(shouldPrecacheAppHtml("tehran/nearby.html")).toBe(false);
    expect(shouldPrecacheAppHtml("tehran/stations/tajrish.html")).toBe(false);
    expect(shouldPrecacheAppHtml("tehran/stations/directory.html")).toBe(false);
    expect(shouldPrecacheAppHtml("isfahan/lines/1.html")).toBe(false);
  });

  it("uses .next/server/app in standard builds without duplicating adapter entries", () => {
    const dist = makeTempDir();
    writeHtml(dist, "server/app/index.html");
    writeHtml(dist, "server/app/route.html");
    writeHtml(dist, "server/app/tehran/stations/tajrish.html");

    const found = collectPrerenderedAppHtml(dist);
    expect(found.source).toBe("app");
    expect(found.files).toHaveLength(3);
    expect(adapterPrecacheEntries(dist)).toEqual([]);
  });

  it("collects and filters prerendered HTML from Next route-cache adapter layout", () => {
    const dist = makeTempDir();
    writeHtml(dist, "server/route-cache/APP_PAGE/aaa111/$/index.html", "<html>home</html>");
    writeHtml(dist, "server/route-cache/APP_PAGE/bbb222/$/route.html", "<html>route</html>");
    writeHtml(dist, "server/route-cache/APP_PAGE/ccc333/$/tehran.html", "<html>tehran</html>");
    writeHtml(dist, "server/route-cache/APP_PAGE/ddd444/$/tehran/map.html", "<html>alias</html>");
    writeHtml(dist, "server/route-cache/APP_PAGE/eee555/$/isfahan/stations.html", "<html>isfahan</html>");
    writeHtml(dist, "server/route-cache/APP_PAGE/fff666/$/tehran/stations/tajrish.html", "<html>guide</html>");
    writeHtml(dist, "server/route-cache/APP_PAGE/ggg777/$/privacy.html", "<html>privacy</html>");
    writeHtml(dist, "server/route-cache/APP_PAGE/hhh888/$/_not-found.html", "<html>404</html>");

    const found = collectPrerenderedAppHtml(dist);
    expect(found.source).toBe("route-cache");
    expect(found.files).toHaveLength(8);

    const entries = adapterPrecacheEntries(dist);
    expect(entries.map((e) => e.url)).toEqual(["/", "/isfahan/stations", "/privacy", "/route", "/tehran"]);
    for (const entry of entries) {
      expect(entry.revision).toMatch(/^[a-f0-9]{32}$/);
    }
  });
});
