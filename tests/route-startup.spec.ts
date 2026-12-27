import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

// Budget the decoded Next.js assets for a fresh, empty planner. Avoid
// timing thresholds on shared runners. Record CPU time for diagnostics.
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
  if (!process.env.BASE_URL) {
    // Baseline 832,120 JS and 92,427 CSS bytes, measured on a production
    // build. Fail missing measurements too, e.g. after a path change.
    expect(metrics.jsBytes).toBeGreaterThan(0);
    expect(metrics.cssBytes).toBeGreaterThan(0);
    expect(metrics.jsBytes).toBeLessThanOrEqual(850_000);
    expect(metrics.cssBytes).toBeLessThanOrEqual(94_000);
  }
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
        if (options?.name !== "metto-timetable") return;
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

test("offline startup can recover the saved timetable without its cached JSON", async ({ page, context }) => {
  await page.goto("/route", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await page.evaluate(async () => {
    const response = await caches.match("/schedule-data.json", { ignoreSearch: true });
    if (!response) throw new Error("Missing cached timetable");
    const data = await response.json();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("metto-schedule", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction("timetable", "readwrite");
    const store = tx.objectStore("timetable");
    const updatedAt = new Date().toISOString();
    store.put({ version: "broken", updatedAt, data: [] }, "active");
    store.put({ version: "saved", updatedAt, data }, "previous");
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      await cache.delete("/schedule-data.json", { ignoreSearch: true });
    }
    if (await caches.match("/schedule-data.json", { ignoreSearch: true })) {
      throw new Error("A cached timetable is still available");
    }
  });
  await page.close();
  await context.setOffline(true);
  const restored = await context.newPage();
  await restored.clock.setFixedTime(new Date("2026-12-20T07:30:00Z"));
  await restored.goto("/route?from=tajrish&to=tehran-sadeghiyeh", { waitUntil: "domcontentloaded" });
  await expect(restored.getByTestId("offline-status")).toHaveAttribute("data-phase", "offline-ready");
  await expect(restored.getByText(/زمان سفر در حال توسعه است/)).toBeVisible();
  await expect(restored.getByTestId("route-segment-card")).toHaveCount(2);
});
