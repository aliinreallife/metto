import { expect, test } from "@playwright/test";
import { STATION_MAP } from "../lib/route";
import { STRINGS } from "../lib/i18n";
import { mockWalkingApi, unavailableWalkingApi } from "./helpers/walking";
import { NOW, mapUrl, prepare, streetFixture, preparedOffline } from "./helpers/pedestrian";

test("walking credits remain compact across basemaps and clear with their paths", async ({ page }) => {
  await prepare(page);
  await streetFixture(page);
  await page.goto(mapUrl(), { waitUntil: "domcontentloaded" });
  const credits = page.locator(".leaflet-control-attribution");
  const provider = credits.getByRole("link", { name: /openrouteservice/ });
  const osm = credits.getByRole("link", { name: /OpenStreetMap/ });
  await expect(provider).toBeVisible();
  await expect(osm).toHaveCount(1);
  await page.getByRole("button", { name: STRINGS.en.satellite, exact: true }).click();
  await expect(provider).toHaveCount(1);
  await expect(osm).toHaveCount(1);
  await page.getByRole("button", { name: STRINGS.en.minimalist, exact: true }).click();
  await expect(provider).toHaveCount(1);
  await expect(osm).toHaveCount(1);
  await page.getByRole("button", { name: STRINGS.en.clearRoute, exact: true }).click();
  await expect(provider).toHaveCount(0);
  await expect(osm).toHaveCount(1);
});

test("provider failure leaves dashed approximations and does not retry in a loop", async ({ page }) => {
  await prepare(page);
  let calls = 0;
  await mockWalkingApi(page, () => {
    calls++;
    return { status: 503, body: { error: "Unavailable" } };
  });
  await page.goto(mapUrl(), { waitUntil: "domcontentloaded" });
  await preparedOffline(page);
  await expect(page.getByTestId("walking-route-info")).toContainText(STRINGS.en.walkRouteApproximate);
  await expect(page.locator("path.metto-walking-path")).toHaveCount(0);
  await expect(page.getByTestId("map-place-card")).toContainText(STRINGS.en.straightLineDistance);
  await expect(page.getByTestId("map-walking-unavailable")).toContainText(STRINGS.en.walkRouteUnavailableLabel);
  const count = calls;
  expect(count).toBeGreaterThan(0);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(2000);
  expect(calls).toBe(count);
});

test("station access and exit paths follow their walking direction and use street times", async ({ page }) => {
  await prepare(page);
  const calls = await streetFixture(page);
  const origin = STATION_MAP.get("tajrish")!.location;
  const dest = STATION_MAP.get("shahid-beheshti")!.location;
  const from = { lat: Number((origin.lat + 0.001).toFixed(5)), lng: origin.lng };
  const to = { lat: Number((dest.lat + 0.001).toFixed(5)), lng: dest.lng };
  await page.goto(`/map?from=tajrish&to=shahid-beheshti&op=${from.lat},${from.lng},Origin&dp=${to.lat},${to.lng},Destination`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("path.metto-walking-path")).toHaveCount(2);
  const cards = page.getByTestId("map-place-card");
  await expect(cards).toHaveCount(2);
  for (const card of await cards.all()) {
    await expect(card).toContainText("1.0 km");
    await expect(card).toContainText("12 min");
    await expect(card).not.toContainText("~");
  }
  await expect(page.getByTestId("walk-suggest")).toHaveCount(0);
  expect(calls.some((url) => {
    const params = new URL(url).searchParams;
    return params.get("fromLat") === from.lat.toFixed(5) && params.get("toLat") === origin.lat.toFixed(5);
  })).toBe(true);
  expect(calls.some((url) => {
    const params = new URL(url).searchParams;
    return params.get("fromLat") === dest.lat.toFixed(5) && params.get("toLat") === to.lat.toFixed(5);
  })).toBe(true);
});

test("saved walking geometry remains bounded after new routes are loaded", async ({ page }) => {
  await prepare(page);
  await streetFixture(page);
  await page.goto(mapUrl(), { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("walking-route-info")).toContainText("Solid lines");
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("metto-walking", 1);
      req.onsuccess = () => resolve(req.result);
    });
    const tx = db.transaction("routes", "readwrite");
    const store = tx.objectStore("routes");
    const all = store.getAll();
    all.onsuccess = () => {
      const base = all.result[0].route;
      for (let i = 0; i < 25; i++) store.put({ key: `old-${i}`, route: { ...base, savedAt: base.savedAt - 100_000 - i } }, `old-${i}`);
    };
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  });
  await page.goto(mapUrl(0.001), { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("walking-route-info")).toContainText("Solid lines");
  const count = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("metto-walking", 1); req.onsuccess = () => resolve(req.result);
    });
    const tx = db.transaction("routes", "readonly");
    const count = await new Promise<number>((resolve) => {
      const request = tx.objectStore("routes").count(); request.onsuccess = () => resolve(request.result);
    });
    db.close(); return count;
  });
  expect(count).toBeLessThanOrEqual(20);
});

for (const lang of ["en", "fa"] as const) {
  test(`Now routes update automatically without reloading (${lang})`, async ({ page }) => {
    await page.clock.install({ time: NOW });
    await page.addInitScript((language) => localStorage.setItem("lang", language), lang);
    await unavailableWalkingApi(page);
    await page.goto("/route?from=tajrish&to=shahid-beheshti", { waitUntil: "domcontentloaded" });
    const summary = page.getByTestId("route-summary-stats");
    await expect(summary).toBeVisible();
    const oldStart = Number(await summary.getAttribute("data-route-start"));
    await page.clock.fastForward(75_000);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(async () => Number(await summary.getAttribute("data-route-start"))).toBeGreaterThan(oldStart);
    await expect(page.getByTestId("route-stale-notice")).toHaveCount(0);
    await expect(page.getByTestId("departure-option")).toHaveCount(0);
  });
}

test("map route automatically updates without manual reload", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await page.addInitScript(() => { localStorage.setItem("lang", "en"); localStorage.setItem("metto.mapSaveNoticeSeen", "1"); });
  await unavailableWalkingApi(page);
  await page.goto("/map?from=tajrish&to=shahid-beheshti", { waitUntil: "domcontentloaded" });
  await preparedOffline(page);
  const state = page.getByTestId("map-route-state");
  const start = Number(await state.getAttribute("data-route-start"));
  expect(start).toBeGreaterThan(0);
  await page.clock.fastForward(75_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(async () => Number(await state.getAttribute("data-route-start"))).toBeGreaterThan(start);
  await expect(page.getByTestId("route-stale-notice")).toHaveCount(0);
});
