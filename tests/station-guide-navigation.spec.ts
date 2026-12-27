import { expect, test } from "@playwright/test";

test("station header line badges link to published line hubs in both languages", async ({ page }) => {
  await page.goto("/tehran/stations/tehran-sadeghiyeh?lang=en");
  const badges = page.getByTestId("station-line-badges");
  await expect(badges.getByRole("link", { name: "View Line 2", exact: true })).toHaveAttribute("href", "/tehran/lines/2?lang=en");
  await expect(badges.getByRole("link", { name: "View Line 5", exact: true })).toHaveAttribute("href", "/tehran/lines/5?lang=en");
  await badges.getByRole("link", { name: "View Line 5", exact: true }).click();
  await expect(page).toHaveURL(/\/tehran\/lines\/5\?lang=en$/);
  await expect(page.getByRole("heading", { name: "Tehran Metro Line 5" })).toBeVisible();
  await page.goto("/tehran/stations/karaj?lang=fa");
  await expect(badges.getByRole("link", { name: "مشاهده خط ۵" })).toHaveAttribute("href", "/tehran/lines/5");
});

test("station header line links are crawlable and only point to published pages", async ({ browser, request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    for (const station of ["/tehran/stations/tehran-sadeghiyeh", "/isfahan/stations/qods", "/tabriz/stations/el-goli"]) {
      await page.goto(station, { waitUntil: "domcontentloaded" });
      const links = await page.getByTestId("station-line-badges").getByRole("link").evaluateAll(elements => elements.map(element => element.getAttribute("href")!));
      expect(links.length).toBeGreaterThan(0);
      for (const href of links) {
        expect(xml).toContain("https://metto.ir" + href);
        expect((await request.get(href)).status()).toBe(200);
      }
    }
  } finally { await context.close(); }
});


test("station line badges use a compact tint and a separate color marker", async ({ page }) => {
  await page.goto("/tehran/stations/tehran-sadeghiyeh");
  const badges = page.getByTestId("station-line-badges");
  await expect(badges.getByTestId("station-line-chip")).toHaveCount(2);
  for (const chip of await badges.getByTestId("station-line-chip").all()) {
    await expect(chip.locator("[aria-hidden=true]")).toHaveCount(1);
    expect(await chip.evaluate(el => el.getBoundingClientRect().height)).toBeLessThanOrEqual(36);
    expect(await chip.evaluate(el => el.style.backgroundColor)).toContain("color-mix");
    expect(await chip.locator("..").evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  }
});

test("station header breadcrumb links the actual published lines", async ({ page }) => {
  await page.goto("/tehran/stations/shahr-e-ziba?lang=fa");
  const breadcrumb = page.getByTestId("station-line-breadcrumb");
  await expect(breadcrumb.getByRole("link", { name: "خط ۶", exact: true })).toHaveAttribute("href", "/tehran/lines/6");
  await expect(breadcrumb.getByRole("link", { name: "ایستگاه‌ها", exact: true })).toHaveCount(0);
  await page.goto("/tehran/stations/tehran-sadeghiyeh?lang=en");
  await expect(breadcrumb.getByRole("link", { name: "Line 2", exact: true })).toHaveAttribute("href", "/tehran/lines/2?lang=en");
  await expect(breadcrumb.getByRole("link", { name: "Line 5", exact: true })).toHaveAttribute("href", "/tehran/lines/5?lang=en");
  await breadcrumb.getByRole("link", { name: "Line 5", exact: true }).click();
  await expect(page).toHaveURL(/\/tehran\/lines\/5\?lang=en$/);
});


async function readyDirectory(page: import("@playwright/test").Page) {
  // Keep the first-visit readiness assertion. Capture the failed installation
  // stage without logging cookies, trip parameters or station searches.
  const failed: number[] = [];
  const record = (res: import("@playwright/test").Response) => {
    if (res.status() >= 400 && new URL(res.url()).origin === new URL(page.url()).origin) failed.push(res.status());
  };
  page.on("response", record);
  try {
    await page.goto("/stations?lang=en");
    await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 120_000 });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  } catch (error) {
    console.info("Directory installation", failed, await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return { active: reg?.active?.state, installing: reg?.installing?.state,
        controlled: !!navigator.serviceWorker.controller,
        timetable: !!await caches.match("/schedule-data.json", { ignoreSearch: true }) };
    }).catch(() => null));
    throw error;
  } finally {
    page.off("response", record);
  }
}

test("visited guide navigation uses local HTML even when the browser has connectivity", async ({ page, context }) => {
  await readyDirectory(page);
  // Visit Tajrish and Line 1 once online so both are cached for this build.
  await page.goto("/tehran/stations/tajrish?lang=en");
  await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
  await page.goto("/tehran/lines/1?lang=en");
  await expect(page.getByRole("heading", { name: "Tehran Metro Line 1" })).toBeVisible();
  await page.goto("/stations?lang=en");
  await page.getByLabel(/Search stations/).fill("Tajrish");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __mettoOffline?: { connectivity?: string } }).__mettoOffline?.connectivity)).toBe("online");
  // Simulate an unusable uplink which still reports navigator.onLine=true.
  // Keep the real worker and cache: no network mock of the guide response.
  await context.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true }));
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true }));
  await context.setOffline(true);
  const started = Date.now();
  await page.getByRole("link", { name: "Station details: Tajrish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
  console.info(`[station navigation] local guide click to heading: ${Date.now() - started}ms; uplink unavailable`);
  await expect(page.locator("#station-timetable")).toBeVisible();
  await page.goto("/tehran/lines/1?lang=en");
  await expect(page.getByRole("heading", { name: "Tehran Metro Line 1" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
});

test("visited guides remain usable with a slow connected browser", async ({ page, context }) => {
  await readyDirectory(page);
  // Visit Tajrish once online to populate the visited-guide cache.
  await page.goto("/tehran/stations/tajrish?lang=en");
  await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
  await page.goto("/stations?lang=en");
  await page.getByLabel(/Search stations/).fill("Tajrish");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  // Throttle only after the guide has been visited and cached.
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false, latency: 1500,
    downloadThroughput: 50 * 1024, uploadThroughput: 20 * 1024,
    connectionType: "cellular3g",
  });
  try {
    const response = page.waitForResponse(res => res.request().resourceType() === "document" &&
      new URL(res.url()).pathname === "/tehran/stations/tajrish");
    await page.getByRole("link", { name: "Station details: Tajrish", exact: true }).click();
    expect((await response).fromServiceWorker()).toBe(true);
    await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
    await expect(page.locator("#station-timetable")).toBeVisible();
    expect(await page.evaluate(() => navigator.onLine)).toBe(true);
  } finally {
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await cdp.detach();
  }
});


test("offline visited guide navigation and timetable interactions remain usable after a worker wakes slowly", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-09-07T10:00:00+03:30"));
  await readyDirectory(page);
  // Visit Tajrish and Line 1 once online so they are cached in this build;
  // leave neighbor station unvisited to verify its explicit offline fallback too.
  await page.goto("/tehran/stations/tajrish?lang=en");
  await expect(page.getByRole("heading", { name: "Tajrish Metro Station", exact: true })).toBeVisible();
  await page.goto("/tehran/lines/1?lang=en");
  await expect(page.getByRole("heading", { name: "Tehran Metro Line 1" })).toBeVisible();
  await page.goto("/stations?lang=en");
  await page.getByLabel(/Search stations/).fill("Tajrish");
  // Emulate an Android service worker waking slowly. Delay only the cache
  // capability message, not the response or native document request.
  await page.evaluate(() => {
    const send = ServiceWorker.prototype.postMessage;
    ServiceWorker.prototype.postMessage = function(message: unknown, transfer?: Transferable[] | StructuredSerializeOptions) {
      if ((message as { type?: string })?.type === "METTO_GUIDE_READY") {
        window.setTimeout(() => Reflect.apply(send, this, [message, transfer]), 600);
      } else Reflect.apply(send, this, [message, transfer]);
    };
  });
  await context.setOffline(true);
  await page.getByRole("link", { name: "Station details: Tajrish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tajrish Metro Station", exact: true })).toBeVisible();
  // Actual timetable controls and rows, rather than the SSR heading alone.
  const timetable = page.locator("section[aria-labelledby=station-timetable]");
  await timetable.getByRole("button", { name: "Sat–Wed", exact: true }).click();
  const expand = timetable.locator('button[aria-controls="station-guide-full-timetable"]');
  await expect(expand).toBeVisible();
  await expand.click();
  await expect(expand).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#station-guide-full-timetable li").first()).toBeVisible();
  await timetable.getByRole("button", { name: "Thursday", exact: true }).click();
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expand.click();
  await expect(page.locator("#station-guide-full-timetable li").first()).toBeVisible();
  // Unvisited neighbor link -> explicit offline fallback, then Back returns to Tajrish.
  const neighbor = page.locator("section[aria-labelledby=station-line-context] ol a").first();
  const neighborPath = await neighbor.getAttribute("href");
  expect(neighborPath).toMatch(/\/tehran\/stations\//);
  await neighbor.click();
  await expect.poll(() => new URL(page.url()).pathname).toBe(neighborPath!.split("?")[0]);
  await expect(page.locator("#main-content").getByTestId("offline-guide-fallback")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
  // Visited line badge -> station on the timeline -> Route -> Map -> breadcrumb.
  await page.getByTestId("station-line-badges").getByRole("link", { name: "View Line 1", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tehran Metro Line 1" })).toBeVisible();
  await page.getByTestId("line-station-timeline").locator('a[href="/tehran/stations/tajrish?lang=en"]').click();
  await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
  // The planner synchronizes the address to trip-only parameters on mount.
  // Observe the full English deep link at commit, before that rewrite.
  const routeLink = page.getByRole("link", { name: "Route to this station", exact: true });
  await expect(routeLink).toHaveAttribute("href", "/route?to=tajrish&lang=en");
  await Promise.all([
    page.waitForURL(/\/route\?to=tajrish&lang=en/, { waitUntil: "commit", timeout: 20_000 }),
    routeLink.click(),
  ]);
  await expect(page.locator("#dest-combobox")).toBeVisible();
  await expect(page.locator("#dest-combobox")).toContainText("Tajrish");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(new URL(page.url()).searchParams.get("to")).toBe("tajrish");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
  await page.getByRole("link", { name: "Show on Metto map", exact: true }).click();
  await expect(page).toHaveURL(/\/map\?station=tajrish&lang=en/);
  await expect(page.locator('[aria-label="Metro on real map"]')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
  await page.getByTestId("station-line-breadcrumb").getByRole("link", { name: "Tehran Metro", exact: true }).click();
  await expect(page).toHaveURL(/\/tehran\?lang=en$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // City landing footer can return to its visited line page without a server Flight fetch.
  await page.locator('a[href="/tehran/lines/1?lang=en"]').first().click();
  await expect(page.getByRole("heading", { name: "Tehran Metro Line 1" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Tehran Metro Line 1" })).toBeVisible();
});

test("Karaj publishes separate first and last trains for all service days without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 640 } });
  try {
    const page = await context.newPage();
    await page.goto("/tehran/stations/karaj", { waitUntil: "domcontentloaded" });
    await expect(page.locator("meta[name=description]")).toHaveAttribute("content", /خط ۵.*اتمسفر و محمدشهر.*اولین و آخرین/);
    await expect(page.getByRole("table")).toHaveCount(3);
    const weekdays = page.getByRole("table", { name: /کرج.*شنبه تا چهارشنبه/ });
    await expect(weekdays.getByRole("row").filter({ hasText: "صادقیه" }).getByRole("cell")).toHaveText(["۵:۲۹", "۲۲:۱۱"]);
    await expect(weekdays.getByRole("row").filter({ hasText: "گلشهر" }).getByRole("cell")).toHaveText(["۶:۱۵", "۲۲:۴۵"]);
    const holidays = page.getByRole("table", { name: /جمعه/ });
    await expect(holidays.getByRole("row").filter({ hasText: "گلشهر" }).getByRole("cell")).toHaveText(["۶:۵۷", "۲۲:۴۲"]);
    expect(await page.locator("table").evaluateAll(tables =>
      tables.every(table => table.scrollWidth <= table.clientWidth + 1))).toBe(true);
  } finally {
    await context.close();
  }
});

test("day selection uses the same destination as the full timetable and excludes unconfirmed times", async ({ page }) => {
  await page.goto("/tehran/stations/karaj?lang=en");
  await expect(page.getByRole("button", { name: /View full timetable/ })).toBeVisible();
  await page.getByRole("button", { name: "Thursday" }).click();
  const table = page.getByRole("table", { name: /Karaj.*Thursday/ });
  await expect(table.getByRole("row").filter({ hasText: "Sadeghiyeh" }).getByRole("cell")).toHaveText(["5:31", "22:11"]);
  await page.getByRole("button", { name: /View full timetable/ }).click();
  const trains = page.locator("#station-guide-full-timetable h3").filter({ hasText: "Sadeghiyeh" }).locator("../..").locator("li");
  await expect(trains.first()).toHaveText("5:31");
  await expect(trains.last()).toHaveText("22:11");
  await page.goto("/tehran/stations/imam-khomeini?lang=en");
  await expect(page.getByText(/cannot verify Line 1/)).toBeVisible();
  await expect(page.getByRole("button", { name: /View full timetable/ })).toBeVisible();
  await expect(page.getByRole("table").getByRole("rowheader")).toHaveCount(2);
  await expect(page.getByRole("table").getByRole("rowheader")).toHaveText([/Line 2/, /Line 2/]);
});
