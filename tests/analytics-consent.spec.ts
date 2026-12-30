import { expect } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";

const google = /^https:\/\/(?:[^/]+\.)?(?:google-analytics\.com|analytics\.google\.com|googletagmanager\.com|google\.com|doubleclick\.net)\//i;
const choiceKey = "metto.analytics.choice.v1";

test("analytics choice defaults off and can be changed offline without affecting cached routing", async ({ page, context }) => {
  const attempted: string[] = [];
  await context.route(google, route => { attempted.push(route.request().url()); return route.abort(); });
  await page.clock.setFixedTime(new Date("2026-12-20T07:30:00Z"));
  await page.goto("/route?from=tajrish&to=imam-khomeini", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("analytics-consent")).toBeVisible();
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
  expect(attempted).toHaveLength(0);
  expect((await context.cookies()).filter(c => /^_ga(?:_|$)/.test(c.name))).toHaveLength(0);
  await page.getByTestId("analytics-decline").click();
  await expect(page.getByTestId("analytics-consent")).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("denied");

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("route-departure")).toBeVisible();
    await expect(page.getByTestId("analytics-consent")).toHaveCount(0);
    await page.getByTestId("analytics-settings").first().click();
    await page.getByTestId("analytics-accept").click();
    await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
    expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("granted");
    await page.getByTestId("analytics-settings").first().click();
    await page.getByTestId("analytics-decline").click();
    expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("denied");
  } finally { await context.setOffline(false); }
  await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
  expect(attempted).toHaveLength(0);
});
