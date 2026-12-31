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
  await expect(page.locator("header").getByTestId("analytics-settings")).toHaveCount(0);
  await expect(page.getByTestId("analytics-settings")).toBeVisible();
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

// Hold hydration off altogether: the initial layout must already contain
// the choice on a cold visit, but not for a returning visitor.
test.describe("first-paint consent layout", () => {
  test.use({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  test("SSR displays the choice before hydration and hides it for a stored decision", async ({ page, context }) => {
    await context.route(/\/_next\/static\/.*\.js(?:\?.*)?$/, route => route.abort());
    const attempted: string[] = [];
    await context.route(google, route => { attempted.push(route.request().url()); return route.abort(); });
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    const strip = page.getByTestId("analytics-consent");
    await expect(strip).toHaveAttribute("data-analytics-initial", "");
    await expect(strip).toBeVisible();
    await expect(page.getByTestId("analytics-accept")).toBeVisible();
    await expect(page.getByTestId("analytics-decline")).toBeVisible();
    await page.evaluate(key => localStorage.setItem(key, "denied"), choiceKey);
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("denied");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(strip).toHaveAttribute("data-analytics-initial", "");
    await expect(page.locator("html")).toHaveAttribute("data-hide-initial-analytics", "");
    await expect(strip).toBeHidden();
    // The same no-hydration scenario must not present a nonfunctional
    // station selector as an enabled control on the Nearby screen.
    await page.goto("/nearby", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("main").locator('button[aria-haspopup="listbox"]').first()).toBeDisabled();
    expect(attempted).toHaveLength(0);
  });
  test("returning denial is hidden even when external CSS and client JS are unavailable", async ({ page, context }) => {
    await context.addInitScript(key => localStorage.setItem(key, "denied"), choiceKey);
    // Reproduce the diagnosed condition deterministically. Critical
    // display CSS must travel with the HTML itself, not a cached bundle.
    await context.route(/\/_next\/static\/.*\.(?:css|js)(?:\?.*)?$/, route => route.abort());
    const attempted: string[] = [];
    await context.route(google, route => { attempted.push(route.request().url()); return route.abort(); });
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    const strip = page.getByTestId("analytics-consent");
    await expect(strip).toHaveAttribute("data-analytics-initial", "");
    await expect(page.locator("html")).toHaveAttribute("data-hide-initial-analytics", "");
    await expect(page.locator("#metto-analytics-critical-style")).toBeAttached();
    await expect(strip).toHaveCSS("display", "none");
    await expect(strip).toBeHidden();
    expect(attempted).toHaveLength(0);
  });

});
