import { devices, expect } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";

const { userAgent, viewport, isMobile, hasTouch, deviceScaleFactor } = devices["Pixel 5"];
test.use({ userAgent, viewport, isMobile, hasTouch, deviceScaleFactor });
const trip = "?from=tajrish&to=tehran-sadeghiyeh";

test("Android profile at 6x CPU slowdown can plan and reopen a cold offline journey", async ({ page, context }) => {
  const session = await context.newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await page.clock.setFixedTime(new Date("2026-12-20T07:30:00Z"));
  await page.addInitScript(() => {
    const stats = { blocking: 0, longest: 0, lcp: 0 };
    Object.assign(window, { mobileVitals: stats });
    new PerformanceObserver(list => {
      for (const task of list.getEntries()) {
        stats.blocking += Math.max(0, task.duration - 50);
        stats.longest = Math.max(stats.longest, task.duration);
      }
    }).observe({ type: "longtask", buffered: true });
    new PerformanceObserver(list => {
      for (const paint of list.getEntries()) stats.lcp = Math.round(paint.startTime);
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  for (const mode of ["online", "offline"]) {
    if (mode === "offline") await context.setOffline(true);
    await page.goto("/route" + trip, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("route-segment-card")).toHaveCount(2);
    await expect(page.getByTestId("route-summary-stats")).toContainText("۱۲:۰۱");
    const resultMs = await page.evaluate(() => Math.round(performance.now()));
    await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase",
      mode === "offline" ? "offline-ready" : "ready", { timeout: 60000 });
    const data = await page.evaluate(() => ({
      ...Reflect.get(window, "mobileVitals"),
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    expect(data.overflow).toBeLessThanOrEqual(0);
    console.log("Android lab", JSON.stringify({ mode, resultMs, ...data }));
  }
});

test("repeated offline map and route switches retain a usable planner and bounded heap", async ({ page, context }) => {
  await page.clock.setFixedTime(new Date("2026-12-20T07:30:00Z"));
  await page.addInitScript(() => localStorage.setItem("metto.mapSaveNoticeSeen", "1"));
  await page.goto("/route" + trip);
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60000 });
  await context.setOffline(true);
  const cdp = await context.newCDPSession(page);
  const samples: { heapMiB: number; cycle: number; documents: number; nodes: number; jsEventListeners: number }[] = [];
  for (let cycle = 1; cycle <= 10; cycle++) {
    await page.locator('footer a[href^="/map"]').first().click();
    await expect(page.locator('[aria-label="Metro on real map"]')).toBeVisible();
    await expect(page.locator(".metro-station-dot").first()).toBeAttached();
    await page.locator('footer a[href^="/route"]').first().click();
    await expect(page.getByTestId("route-segment-card")).toHaveCount(2);
    await expect(page.getByTestId("route-summary-stats")).toContainText("۱۲:۰۱");
    await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "offline-ready");
    // A cross-document navigation may still be unloading the previous
    // document at first paint. Measure retention after it has been released.
    await page.waitForLoadState("load");
    await expect.poll(async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Memory.getDOMCounters")).documents;
    }, { timeout: 5000 }).toBeLessThanOrEqual(3);
    const { usedSize } = await cdp.send("Runtime.getHeapUsage");
    samples.push({ cycle, heapMiB: +(usedSize / 1048576).toFixed(2), ...await cdp.send("Memory.getDOMCounters") });
  }
  console.log("Offline memory", JSON.stringify(samples));
  // Compare warmed windows. This catches gross retention, not every leak.
  const mean = (a: typeof samples) => a.reduce((n, s) => n + s.heapMiB, 0) / a.length;
  expect(mean(samples.slice(-3))).toBeLessThan(mean(samples.slice(1, 4)) + 16);
});

test("Speed Insights is configured for sampled, path-only planner measurements", async ({ page }) => {
  // Observe the SDK queue without transmitting any synthetic visit.
  // Hosted deployments can assign an opaque first-party script path.
  await page.route(/\/script\.js(?:\?.*)?$/, route => route.fulfill({
    status: 200, contentType: "application/javascript", body: "",
  }));
  // The test intentionally opts in to inspect the existing SDK settings.
  // Block the GA loader; this case measures configuration, not GA traffic.
  await page.route("https://www.googletagmanager.com/**", route => route.abort());
  await page.goto("/route" + trip);
  const script = page.locator('script[data-sdkn^="@vercel/speed-insights"]');
  await expect(page.getByTestId("analytics-consent")).toBeVisible();
  await expect(script).toHaveCount(0);
  await page.getByTestId("analytics-accept").click();
  await expect(script).toHaveAttribute("data-sample-rate", "0.1");
  await expect.poll(() => page.evaluate(() => {
    type Hook = (event: { url: string }) => { url: string } | null;
    const queue = Reflect.get(window, "siq") as [string, Hook][] | undefined;
    const hook = queue?.find(([key]) => key === "beforeSend")?.[1];
    if (!hook) return null;
    const result = hook({ url: location.origin + "/route?from=a&to=b&op=1,2#private" });
    // Preview must never submit Vercel data. Production sanitization is
    // exercised by the dependency-free speedInsightPage unit tests.
    return location.hostname === "metto.ir" ? result?.url === "https://metto.ir/route" : result === null;
  })).toBe(true);
});
