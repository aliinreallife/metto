import { expect } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";

const google = /^https:\/\/(?:[^/]+\.)?(?:google-analytics\.com|analytics\.google\.com|googletagmanager\.com|google\.com|doubleclick\.net)\//i;
const choiceKey = "metto.analytics.choice.v1";

test("analytics choice defaults off and can be changed offline without affecting cached routing", async ({ page, context }) => {
  const attempted: string[] = [];
  await context.route(google, route => { attempted.push(route.request().url()); return route.abort(); });
  await page.clock.setFixedTime(new Date("2026-12-20T07:30:00Z"));
  await page.goto("/route", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("analytics-consent")).toBeVisible();
  await expect(page.locator("header").getByTestId("analytics-settings")).toHaveCount(0);
  await expect(page.getByTestId("analytics-settings")).toHaveCount(0);
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
  expect(attempted).toHaveLength(0);
  expect((await context.cookies()).filter(c => /^_ga(?:_|$)/.test(c.name))).toHaveLength(0);
  await page.getByTestId("analytics-decline").click();
  await expect(page.getByTestId("analytics-consent")).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("denied");

  await context.setOffline(true);
  try {
    await page.goto("/route?from=tajrish&to=imam-khomeini", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("route-departure")).toBeVisible();
    await expect(page.getByTestId("analytics-consent")).toHaveCount(0);
    await page.getByRole("link", { name: "حریم خصوصی", exact: true }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByTestId("analytics-settings")).toBeVisible();
    await page.getByTestId("analytics-settings").click();
    await page.getByTestId("analytics-accept").click();
    await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
    expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("granted");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("analytics-consent")).toHaveCount(0);
    await page.getByTestId("analytics-settings").click();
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

// A first-time rider should be able to use the planner and its fixed mobile
// navigation without dismissing the optional bottom card.
for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`bottom consent card preserves controls at ${viewport.width}×${viewport.height}`, async ({ page, context }) => {
    await page.setViewportSize(viewport);
    const attempted: string[] = [];
    await context.route(google, route => { attempted.push(route.request().url()); return route.abort(); });
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    const card = page.getByTestId("analytics-consent");
    const main = page.locator("[data-app-main]");
    const yes = page.getByTestId("analytics-accept");
    const no = page.getByTestId("analytics-decline");
    await expect(card).toBeVisible();
    await expect(card).toHaveCSS("position", "fixed");
    await expect(yes).toBeVisible();
    await expect(no).toBeVisible();
    await expect.poll(async () => {
      const [c, m, a, b] = await Promise.all([card.boundingBox(), main.boundingBox(), yes.boundingBox(), no.boundingBox()]);
      const footer = viewport.width < 768 ? await page.locator("footer.fixed.bottom-0").boundingBox() : null;
      if (!c || !m || !a || !b || (viewport.width < 768 && !footer)) return false;
      return c.y >= m.y && c.y < m.y + m.height && c.x >= 0 && c.x + c.width <= viewport.width + 1
        && c.y + c.height <= (footer?.y ?? viewport.height) + 1
        && a.height >= 44 && b.height >= 44 && Math.abs(a.width - b.width) <= 1
        && a.y + a.height <= c.y + c.height + 1 && b.y + b.height <= c.y + c.height + 1;
    }).toBe(true);
    await expect(page.locator("#origin-combobox")).toBeVisible();
    await expect(page.locator("#origin-combobox")).toBeEnabled();
    await page.locator("#origin-combobox").click({ trial: true });
    await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
    expect(attempted).toHaveLength(0);
    const before = await main.boundingBox();
    await no.click();
    await expect(card).toHaveCount(0);
    const after = await main.boundingBox();
    expect(Math.abs(before!.height - after!.height)).toBeLessThanOrEqual(1);
    await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
    expect(attempted).toHaveLength(0);
  });
}


test("English bottom card works with the landing page and does not reappear after denial", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await context.addInitScript(() => localStorage.setItem("lang", "en"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const card = page.getByTestId("analytics-consent");
  await expect(card).toHaveAttribute("dir", "ltr");
  await expect(card.getByRole("heading", { name: "Your choice" })).toBeVisible();
  await expect(page.locator("#hero h1")).toBeVisible();
  await expect(page.getByTestId("analytics-accept")).toBeVisible();
  await expect(page.getByTestId("analytics-decline")).toBeVisible();
  await page.getByTestId("analytics-decline").click();
  await expect(card).toHaveCount(0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(card).toBeHidden();
  await expect(page.getByTestId("analytics-settings")).toHaveCount(0);
  await page.goto("/route", { waitUntil: "domcontentloaded" });
  await expect(card).toBeHidden();
  await page.goto("/map", { waitUntil: "domcontentloaded" });
  await expect(card).toBeHidden();
});

test("affirmative choice is remembered on navigation and settings exist only on privacy", async ({ page, context }) => {
  await context.route(google, route => route.abort());
  await page.goto("/route", { waitUntil: "domcontentloaded" });
  await page.getByTestId("analytics-accept").click();
  await expect(page.getByTestId("analytics-consent")).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("granted");
  for (const path of ["/route", "/stations", "/nearby", "/map", "/"]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("analytics-consent")).toBeHidden();
    await expect(page.getByTestId("analytics-settings")).toHaveCount(0);
  }
  await page.goto("/privacy", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("analytics-consent")).toBeHidden();
  await expect(page.getByTestId("analytics-settings")).toBeVisible();
  await page.getByTestId("analytics-settings").click();
  await page.getByTestId("analytics-decline").click();
  expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("denied");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("analytics-consent")).toBeHidden();
});

test("first visit to map or a shared journey keeps controls clear and analytics off", async ({ page, context }) => {
  const attempted: string[] = [];
  await context.route(google, route => { attempted.push(route.request().url()); return route.abort(); });
  for (const path of ["/map", "/nearby", "/stations", "/route?from=tajrish&to=imam-khomeini", "/isfahan/route?from=a&to=b&at=2026-11-02T09:05"]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("analytics-consent")).toBeHidden();
    await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
  }
  expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBeNull();
  expect(attempted).toHaveLength(0);
});
