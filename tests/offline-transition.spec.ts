import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("Persian fonts and a fresh journey survive a tunnel, reconnect and another cold launch", async ({ page, context }) => {
  const instant = new Date("2026-12-20T07:30:00Z");
  await page.clock.setFixedTime(instant);
  await page.goto("/route", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60000 });
  await expect.poll(() => page.evaluate(async () => {
    const entries = await Promise.all((await caches.keys()).map(async key => (await (await caches.open(key)).keys())));
    return entries.flat().filter(r => new URL(r.url).pathname.endsWith(".woff2")).length;
  })).toBeGreaterThan(0);
  const journey = "/route?from=tajrish&to=tehran-sadeghiyeh";
  await page.goto(journey, { waitUntil: "domcontentloaded" });
  await context.setOffline(true);
  const status = page.getByTestId("offline-status");
  await expect(status).toHaveAttribute("data-phase", "offline-ready");
  const summary = page.getByTestId("route-summary-stats");
  await expect(summary).toContainText("۱۲:۰۱");
  const expected = await summary.innerText();
  const legs = page.getByTestId("route-segment-card");
  await expect(legs).toHaveCount(2);
  const expectedLegs = await legs.allInnerTexts();
  await page.evaluate(() => { document.documentElement.dataset.tripMarker = "same-page"; });
  await context.setOffline(false);
  await expect(status).toHaveAttribute("data-phase", "ready");
  await expect(page.locator("html")).toHaveAttribute("data-trip-marker", "same-page");
  expect(await summary.innerText()).toBe(expected);
  await page.close();
  await context.setOffline(true);
  const fresh = await context.newPage();
  await fresh.clock.setFixedTime(new Date("2026-12-27T07:30:00Z"));
  await fresh.goto(journey, { waitUntil: "domcontentloaded" });
  await expect(fresh.getByTestId("offline-status")).toHaveAttribute("data-phase", "offline-ready");
  await expect(fresh.getByTestId("route-segment-card")).toHaveCount(2);
  expect(await fresh.evaluate(async () => {
    await document.fonts.ready;
    const faces = await document.fonts.load('16px Vazirmatn', "مترو تهران");
    return faces.length > 0 && faces.every(face => face.status === "loaded");
  })).toBe(true);
  // Compare at the same fixed service instant, independent of next week's holidays.
  await fresh.clock.setFixedTime(instant);
  await fresh.reload({ waitUntil: "domcontentloaded" });
  await expect(fresh.getByTestId("offline-status")).toHaveAttribute("data-phase", "offline-ready");
  await expect(fresh.getByTestId("route-summary-stats")).toContainText("۱۲:۰۱");
  expect(await fresh.getByTestId("route-segment-card").allInnerTexts()).toEqual(expectedLegs);
});

test("local station search works while the first timetable download is stalled", async ({ context, page }) => {
  let stalled = false;
  let release!: () => void;
  const resumed = new Promise<void>(resolve => { release = resolve; });
  await context.route("**/schedule-data.json", async route => {
    stalled = true;
    await resumed;
    await route.continue();
  });
  try {
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    await expect.poll(() => stalled).toBe(true);
    await page.getByRole("button", { name: "مبدأ", exact: true }).first().click();
    await page.getByRole("combobox", { name: "ایستگاه یا نام مکان…", exact: true }).first().fill("تج");
    await page.getByRole("listbox").getByRole("option", { name: /تجریش/ }).first().click();
    await expect(page).toHaveURL(/from=tajrish/);
  } finally {
    release();
  }
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await context.setOffline(true);
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "offline-ready");
  await expect(page).toHaveURL(/from=tajrish/);
});

test("repeated tunnel outages with a false online signal preserve both legs under latency", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-20T07:30:00Z"));
  await page.goto("/route?from=tajrish&to=tehran-sadeghiyeh");
  const status = page.getByTestId("offline-status");
  await expect(status).toHaveAttribute("data-phase", "ready", { timeout: 60000 });
  const legs = page.getByTestId("route-segment-card");
  await expect(legs).toHaveCount(2);
  const original = await legs.allInnerTexts();
  // A VPN can drop the reachability probe without any browser offline event.
  // Inject faults only at the probe boundary, leaving SW and timetable intact.
  await page.evaluate(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (new URL(url, location.href).pathname === "/api/connectivity") {
        await new Promise(resolve => setTimeout(resolve, 650));
        if (document.documentElement.dataset.tunnel === "closed") throw new TypeError("Network unavailable");
      }
      return fetch(input, init);
    };
  });
  for (const offline of [true, false, true, false]) {
    await page.evaluate(block => {
      document.documentElement.dataset.tunnel = block ? "closed" : "open";
      window.dispatchEvent(new Event("pageshow"));
    }, offline);
    await expect(status).toHaveAttribute("data-phase", offline ? "offline-ready" : "ready");
    expect(await page.evaluate(() => navigator.onLine)).toBe(true);
    await expect(page.getByTestId("route-summary-stats")).toContainText("۱۲:۰۱");
    expect(await legs.allInnerTexts()).toEqual(original);
  }
});
