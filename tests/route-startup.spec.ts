import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

// Compare fresh mobile starts on the same CI browser. These are diagnostics,
// not Lighthouse scores. Only correctness and layout are pass/fail signals.
test.use({ viewport: { width: 390, height: 844 }, colorScheme: "dark", isMobile: true, hasTouch: true });

test("mobile planner starts without interaction or horizontal overflow", async ({ page, context }) => {
  const session = await context.newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    const durations: number[] = [];
    Object.assign(window, { plannerTasks: durations });
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) durations.push(entry.duration);
    }).observe({ type: "longtask", buffered: true });
  });
  await page.goto("/route", { waitUntil: "domcontentloaded" });
  const main = page.locator("#main-content");
  await expect(main.getByRole("button", { name: "مبدأ", exact: true }).first()).toBeVisible();
  await expect(main.getByRole("button", { name: "مقصد", exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const metrics = await page.evaluate(() => {
    const durations = (window as Window & { plannerTasks?: number[] }).plannerTasks ?? [];
    const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const bytes = (pattern: RegExp) => resources
      .filter(entry => pattern.test(new URL(entry.name).pathname))
      .reduce((sum, entry) => sum + entry.decodedBodySize, 0);
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      jsBytes: bytes(/\/_next\/static\/.*\.js$/),
      cssBytes: bytes(/\/_next\/static\/.*\.css$/),
      maxTaskMs: Math.max(...durations, 0),
      over50Ms: durations.reduce((sum, duration) => sum + Math.max(0, duration - 50), 0),
      readyMs: Math.round(performance.now()),
    };
  });
  await session.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  expect(metrics.overflow).toBeLessThanOrEqual(0);
  const capture = await main.screenshot({ animations: "disabled" });
  console.log("Planner startup", JSON.stringify({
    ...metrics, formSha256: createHash("sha256").update(capture).digest("hex"),
  }));
});

test("first journey after a cold offline restart matches the no-worker fallback", async ({ page, context }) => {
  // Install from the empty form. No journey/result chunk has run in this profile.
  await page.goto("/route", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await page.close();
  await context.setOffline(true);
  const journey = "/route?from=tajrish&to=tehran-sadeghiyeh";
  const instant = new Date("2026-12-20T07:30:00Z");
  const offline = await context.newPage();
  await offline.clock.setFixedTime(instant);
  await offline.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", event => {
          if (event.data?.type === "done" && event.data.rows > 0) {
            document.documentElement.dataset.timetableSource = event.data.source;
          }
        });
      }
    };
  });
  await offline.goto(journey, { waitUntil: "domcontentloaded" });
  await expect(offline.getByTestId("offline-status")).toHaveAttribute("data-phase", "offline-ready");
  await expect(offline.locator("html")).toHaveAttribute("data-timetable-source", "bundled");
  await expect(offline.getByText(/زمان سفر در حال توسعه است/)).toBeVisible();
  const summary = await offline.getByTestId("route-summary-stats").innerText();
  const legs = await offline.getByTestId("route-segment-card").allInnerTexts();
  expect(legs.length).toBeGreaterThan(1);
  await offline.close();

  // Embedded browsers and CSP may prevent worker creation.
  const fallback = await context.newPage();
  await fallback.clock.setFixedTime(instant);
  await fallback.addInitScript(() => {
    Object.defineProperty(window, "Worker", { value: undefined });
  });
  await fallback.goto(journey, { waitUntil: "domcontentloaded" });
  await expect(fallback.getByTestId("offline-status")).toHaveAttribute("data-phase", "offline-ready");
  await expect(fallback.getByText(/زمان سفر در حال توسعه است/)).toBeVisible();
  expect(await fallback.getByTestId("route-summary-stats").innerText()).toEqual(summary);
  expect(await fallback.getByTestId("route-segment-card").allInnerTexts()).toEqual(legs);
});
