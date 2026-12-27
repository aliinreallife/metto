import { expect, test } from "@playwright/test";
import { STRINGS } from "../lib/i18n";
import { mapUrl, accessible, prepare, streetFixture, preparedOffline } from "./helpers/pedestrian";

test("street geometry and distances persist offline; uncached endpoints stay approximate", async ({ page, context }) => {
  await prepare(page);
  const calls = await streetFixture(page);
  await page.goto(mapUrl(), { waitUntil: "domcontentloaded" });
  const path = page.locator("path.metto-walking-path");
  await expect(path).toHaveCount(1);
  const geometry = (await path.getAttribute("d")) ?? "";
  expect((geometry.match(/[ML]/g) ?? []).length).toBeGreaterThanOrEqual(3);
  await expect(path).not.toHaveAttribute("stroke-dasharray", /\S/);
  const card = page.getByTestId("map-place-card");
  await expect(card).toContainText("1.0 km");
  await expect(card).toContainText("12 min");
  await expect(card).not.toContainText("~");
  await expect(page.getByTestId("walking-route-info")).toContainText("Solid lines");
  const explanationBounds = await page.getByTestId("walking-route-info").boundingBox();
  expect(explanationBounds?.height).toBeLessThanOrEqual(1);
  await expect(page.locator(".leaflet-control-attribution").getByRole("link", { name: /openrouteservice/ })).toBeVisible();
  await accessible(page);
  await preparedOffline(page);
  const initialRequests = calls.length;
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(path).toHaveCount(1);
  await expect(card).toContainText("1.0 km");
  await expect(page.getByTestId("walking-route-info")).toContainText("previously loaded");
  await expect(card).toContainText("Saved");
  expect(calls.length).toBe(initialRequests);
  await page.goto(mapUrl(0.01), { waitUntil: "domcontentloaded" });
  await expect(page.locator('[aria-label="Metro on real map"]')).toBeVisible();
  await expect(page.getByTestId("walking-route-info")).toContainText(STRINGS.en.walkRouteApproximate);
  await expect(path).toHaveCount(0);
  await expect(card).toContainText("Approximate");
  await expect(page.locator("path.metto-walking-approximation")).toHaveCount(0);
  expect(calls.length).toBe(initialRequests);
});

for (const lang of ["en", "fa"] as const) {
  test(`new origin and destination work offline without a document reload (${lang})`, async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(page, lang);
    const calls = await streetFixture(page);
    await page.goto("/map?map=35.702,51.4,14", { waitUntil: "domcontentloaded" });
    await expect(page.locator('[aria-label="Metro on real map"]')).toBeVisible();
    await preparedOffline(page);
    await context.setOffline(true);
    await expect(page.getByTestId("map-offline-banner")).toBeVisible();
    const initialRequests = calls.length;
    const documents: string[] = [];
    page.on("request", (request) => { if (request.resourceType() === "document") documents.push(request.url()); });
    await page.evaluate(() => { document.documentElement.dataset.offlineMapDocument = "original"; });
    const t = STRINGS[lang];

    for (const [index, role] of (["origin", "dest"] as const).entries()) {
      const map = await page.locator('[aria-label="Metro on real map"]').boundingBox();
      expect(map).toBeTruthy();
      await page.mouse.click(map!.x + map!.width * (index === 0 ? 0.2 : 0.8), map!.y + map!.height * 0.62);
      const pick = page.getByTestId("map-pick-card");
      await expect(pick).toBeVisible();
      await pick.getByRole("button", { name: role === "origin" ? t.setAsOrigin : t.setDestination, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`[?&]${role === "origin" ? "op" : "dp"}=`));
      await expect(pick).toHaveCount(0);
      await expect(page.locator("html")).toHaveAttribute("data-offline-map-document", "original");
    }

    const params = new URL(page.url()).searchParams;
    expect(params.get("from")).toBeTruthy();
    expect(params.get("to")).toBeTruthy();
    expect(params.get("op")).not.toBe(params.get("dp"));
    await expect(page.locator("path.metto-walking-path")).toHaveCount(0);
    await expect(page.locator("path.metto-walking-approximation")).toHaveCount(0);
    await expect(page.getByTestId("map-place-card").first()).toContainText(t.walkRouteApproximateLabel);
    expect(documents).toEqual([]);
    expect(calls.length).toBe(initialRequests);
    await accessible(page);
  });
}
