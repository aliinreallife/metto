import { expect, type BrowserContext, type Page } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";
import fs from "node:fs";
import path from "node:path";

// Production offline suite: real `next start` build + real browser offline.
// Never touches live Nominatim/CARTO/Esri/upstream-holiday (all intercepted).
// Run: pnpm build && pnpm test:e2e:offline
//
// Flow: online setup → readiness → interactive station select + route →
// cold offline reload → route/stations/nearby/map → place-search + holiday
// offline behavior → restore + recover.

const ORIGIN_ID = "tajrish";
const DEST_ID = "tehran-sadeghiyeh";
const ORIGIN_FA = "تجریش";

const THIRD_PARTY = [
  "**://nominatim.openstreetmap.org/**",
  "**://*.arcgisonline.com/**",
  "**://*.basemaps.cartocdn.com/**",
  "**://api.timestamp.ir/**",
];

async function blockThirdParty(
  context: BrowserContext,
  upstreamHits: { count: number },
) {
  for (const pattern of THIRD_PARTY) {
    await context.route(pattern, (route) => {
      if (pattern.includes("timestamp")) upstreamHits.count += 1;
      return route.abort("blockedbyclient");
    });
  }
}

// A reload can immediately replace one controlled client with another and
// keep a waiting worker blocked forever. Close *all* clients between probes.
// No skipWaiting, unregister, cache reset or manual activation is allowed.
async function reopenAfterUpdate(page: Page): Promise<Page> {
  const context = page.context();
  await page.close();
  let reopened = await context.newPage();
  await expect.poll(async () => {
    if (reopened.isClosed()) reopened = await context.newPage();
    await reopened.goto("/route", { waitUntil: "domcontentloaded" });
    const activated = await reopened.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return reg?.active?.state === "activated" &&
        reg.active === navigator.serviceWorker.controller && !reg.waiting && !reg.installing;
    });
    if (!activated) await reopened.close();
    return activated;
  }, { timeout: 15_000, intervals: [250, 500, 1000] }).toBe(true);
  await waitForOfflineReady(reopened);
  return reopened;
}

/** Wait until the app declares the offline core ready. */
async function waitForOfflineReady(page: Page) {
  const status = page.getByTestId("offline-status");
  await expect(status).toBeAttached({ timeout: 60_000 });
  await expect
    .poll(
      async () =>
        status.getAttribute("data-phase").then((p) => p ?? "unknown"),
      { timeout: 60_000 },
    )
    .not.toBe("preparing");
  const phase = await status.getAttribute("data-phase");
  expect(["ready", "offline-ready"]).toContain(phase);
}

/** Route result is visible (arrival stat + line badge). */
async function expectRouteResult(page: Page) {
  await expect(page.getByText("رسیدن", { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("خط", { exact: false }).first()).toBeVisible();
}

test.describe("metto offline PWA", () => {
  test.beforeEach(async ({ context }) => {
    // A visible arrival requires daytime service. Keep the same service
    // instant on every new page, including post-upgrade and cold launches.
    await context.clock.setFixedTime(new Date("2026-12-20T07:30:00Z"));
    // Tehran coordinate for geolocation-dependent paths.
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 35.6892, longitude: 51.389 });
  });

  test("cold offline restart keeps the metro planner working", async ({
    context,
  }) => {
    const upstreamHits = { count: 0 };
    await blockThirdParty(context, upstreamHits);

    // 1-4. Online setup + readiness (silent: no user-facing prep text).
    let page = await context.newPage();
    const offlineLogs: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "debug" && msg.text().includes("[metto Offline]")) {
        offlineLogs.push(msg.text());
      }
    });
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    await waitForOfflineReady(page);
    await expect(
      page.getByText("در حال آماده‌سازی آفلاین"),
    ).toHaveCount(0);
    await expect(
      page.getByText("متو برای استفاده آفلاین آماده است"),
    ).toHaveCount(0);
    await expect(page.getByText("Preparing offline")).toHaveCount(0);
    await expect(
      page.getByText("metto is ready for offline use"),
    ).toHaveCount(0);
    expect(offlineLogs.length).toBeGreaterThan(0);
    // Healthy run: the registration-failure probe must stay silent.
    expect(
      offlineLogs.filter((l) => l.includes("registration failed")),
    ).toHaveLength(0);
    // No update banner ever: silent lifecycle means no "new version" text
    // and no refresh CTA in the status area.
    await expect(
      page.getByTestId("offline-status").getByText("نسخه جدید"),
    ).toHaveCount(0);
    await expect(
      page.getByTestId("offline-status").getByRole("button"),
    ).toHaveCount(0);

    // 5-7. Interactive station select + route calc (origin via combobox).
    // Trigger name comes from the associated <label> (مبدأ), not the
    // placeholder content; dropdown items are role=option since #44.
    const originToggle = page.getByRole("button", {
      name: "مبدأ",
      exact: true,
    });
    await originToggle.first().click();
    const searchInput = page.getByRole("combobox", { name: "ایستگاه یا نام مکان…", exact: true }).first();
    await searchInput.fill(ORIGIN_FA);
    await page
      .getByRole("option", { name: new RegExp(ORIGIN_FA) })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`from=${ORIGIN_ID}`), {
      timeout: 15_000,
    });

    // Destination via shareable URL (same state path as tab switches).
    await page.goto(`/route?from=${ORIGIN_ID}&to=${DEST_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expectRouteResult(page);
    expect(upstreamHits.count).toBe(0);

    // 8-10. Browser-level offline + COLD start of `/route` (fresh page in the
    // same profile, exactly like reopening the app — never a warm reload).
    await context.setOffline(true);
    await page.close();
    page = await context.newPage();
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    // Cold boot must hydrate schedule + holiday data from cache (not HTTP
    // cache luck) before the planner can run — poll for the steady state.
    await expect
      .poll(
        async () =>
          page
            .getByTestId("offline-status")
            .getAttribute("data-phase")
            .then((p) => p ?? "unknown"),
        { timeout: 60_000 },
      )
      .toBe("offline-ready");

    // 11. Station-to-station route calc while offline (no global offline
    // banner: the planner simply works).
    await page.goto(`/route?from=${ORIGIN_ID}&to=${DEST_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expectRouteResult(page);
    await expect(page.getByText("شما آفلاین هستید")).toHaveCount(0);

    // 12-13. Station search works offline (stations page, direct load).
    // :visible because Next may briefly retain a hidden transition copy.
    await page.goto("/stations", { waitUntil: "domcontentloaded" });
    const stationSearch = page.locator(
      'input[placeholder="جستجوی ایستگاه…"]:visible',
    );
    await expect(stationSearch).toBeVisible({ timeout: 30_000 });
    await stationSearch.fill(ORIGIN_FA);
    await expect(
      page.getByRole("heading", { name: ORIGIN_FA }).first(),
    ).toBeVisible({ timeout: 15_000 });

    // 14. Nearby loads offline; mocked GPS yields local results.
    await page.goto("/nearby", { waitUntil: "domcontentloaded" });
    await page
      .getByRole("button", { name: /موقعیت من|استفاده از موقعیت من/ })
      .first()
      .click();
    await expect(
      page.getByRole("heading", { name: /.+/ }).first(),
    ).toBeVisible({ timeout: 20_000 });

    // 15-17. Map loads offline, vectors render, basemap note shows.
    await page.goto("/map", { waitUntil: "domcontentloaded" });
    await expect(
      page.locator('[aria-label="Metro on real map"]'),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByText("بدون اینترنت", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });

    // 18-20. Landmark search explains the Internet requirement offline.
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    await page
      .getByRole("button", { name: "مبدأ", exact: true })
      .first()
      .click();
    await page.getByRole("combobox", { name: "ایستگاه یا نام مکان…", exact: true }).first().fill("Iran Mall");
    await expect(
      page.getByText("برای جستجوی مکان به اینترنت نیاز است."),
    ).toBeVisible({ timeout: 15_000 });
    // Station search still works alongside the offline place note.
    await page.getByRole("combobox", { name: "ایستگاه یا نام مکان…", exact: true }).first().fill(ORIGIN_FA);
    await expect(
      page.getByRole("option", { name: new RegExp(ORIGIN_FA) }).first(),
    ).toBeVisible({ timeout: 15_000 });

    // 21-23. Timetable renders offline from the local dataset with the
    // Tehran-date day type auto-selected; clicking outside the sheet
    // closes it; routing made zero upstream holiday calls.
    await page.goto("/stations", { waitUntil: "domcontentloaded" });
    await page
      .locator('input[placeholder="جستجوی ایستگاه…"]:visible')
      .fill(ORIGIN_FA);
    await page.getByRole("button", { name: /برنامه/ }).first().click();
    await expect(page.getByText("برنامه حرکت").first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByRole("button", { name: /شنبه تا چهارشنبه|پنجشنبه|جمعه/ }).first(),
    ).toBeVisible();
    // Clicking outside the sheet closes it (not only the X button).
    await page.mouse.click(10, 10);
    await expect(page.getByText("برنامه حرکت")).toBeHidden({ timeout: 5_000 });
    expect(upstreamHits.count).toBe(0);

    // 24-25. Restore network; app recovers (ready again, route works).
    await context.setOffline(false);
    await page.goto(`/route?from=${ORIGIN_ID}&to=${DEST_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expectRouteResult(page);
    await expect(page.getByTestId("offline-status")).toHaveAttribute(
      "data-phase",
      /ready|preparing/,
      { timeout: 30_000 },
    );
  });

  test("map overlay cards never overlap, online or offline", async ({
    context,
  }) => {
    const page = await context.newPage();
    const pinsUrl =
      `/map?from=${ORIGIN_ID}&to=${DEST_ID}` +
      `&op=35.7448,51.3755,مبدأ تست` +
      `&dp=35.7000,51.4000,مقصد تست`;
    await page.goto(pinsUrl, { waitUntil: "domcontentloaded" });
    await expect(
      page.locator('[aria-label="Metro on real map"]'),
    ).toBeVisible({ timeout: 30_000 });

    async function assertStackedTopToBottom() {
      // Every visible card in the top stack must sit fully below the
      // previous one (2px tolerance for subpixel rounding).
      // Measure one rendered frame. Separate browser round trips can mix
      // coordinates from before and after the notice changes height.
      const boxes = await page.locator('[data-testid="map-offline-banner"], [data-testid="map-place-card"]')
        .evaluateAll(nodes => nodes.map(node => {
          const { y, height } = node.getBoundingClientRect();
          return { y, height };
        }).filter(box => box.height > 0));
      // Order top-to-bottom as they appear in the stack.
      boxes.sort((a, b) => a.y - b.y);
      expect(boxes.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].y).toBeGreaterThanOrEqual(
          boxes[i - 1].y + boxes[i - 1].height - 2,
        );
      }
    }

    // Online: save notice + 2 place cards stacked without overlap.
    await expect(page.getByTestId("map-place-card")).toHaveCount(2, {
      timeout: 15_000,
    });
    await assertStackedTopToBottom();

    // Offline: banner replaces the notice; banner + 2 cards still stacked.
    await context.setOffline(true);
    await expect(
      page.getByText("بدون اینترنت", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("map-offline-banner")).toBeVisible();
    await expect(page.getByTestId("map-place-card")).toHaveCount(2);
    await assertStackedTopToBottom();
    await context.setOffline(false);
  });

  // LOCAL-ONLY (@local-only): simulates a new deployment by appending bytes
  // to the SERVED public/sw.js on local disk, then expects reg.update() to
  // discover a waiting worker. Impossible against an immutable remote
  // (Vercel Preview) deployment, where local disk writes never reach the
  // server — so the remote preview suite excludes this tag (see
  // `test:e2e:preview`). Never delete: it guards the silent-update contract.
  test("waiting worker stays silent, never reloads, activates naturally @local-only", async ({
    context,
  }) => {
    const page = await context.newPage();
    const swLogs: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "debug" && msg.text().includes("[metto Offline]")) {
        swLogs.push(msg.text());
      }
    });
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    await waitForOfflineReady(page);

    // Marker: any automatic reload would wipe window state.
    await page.evaluate(() => {
      (window as unknown as { __updateProbe?: number }).__updateProbe = 1;
    });

    // Simulate a newly deployed worker: byte-different sw.js on disk, then
    // an update check. It installs and waits (skipWaiting is false) while
    // this page keeps running. Restored afterwards no matter what.
    const swPath = path.join(process.cwd(), "public", "sw.js");
    const originalSw = fs.readFileSync(swPath, "utf8");
    try {
      fs.appendFileSync(swPath, "\n;// e2e simulated release\n");
      await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      });
      await expect
        .poll(
          async () =>
            page.evaluate(async () => {
              const reg = await navigator.serviceWorker.getRegistration();
              return reg?.waiting ? reg.waiting.scriptURL : null;
            }),
          { timeout: 30_000 },
        )
        .not.toBeNull();

      // The waiting worker must not interrupt: no reload, no banner, no CTA.
      await page.waitForTimeout(3000);
      expect(
        await page.evaluate(
          () => (window as unknown as { __updateProbe?: number }).__updateProbe,
        ),
      ).toBe(1);
      await expect(
        page.getByTestId("offline-status").getByText("نسخه جدید"),
      ).toHaveCount(0);
      await expect(
        page.getByTestId("offline-status").getByRole("button"),
      ).toHaveCount(0);
      // Console-only diagnostics may note the waiting worker.
      expect(swLogs.some((l) => l.includes("waiting"))).toBe(true);

      // The app remains fully functional while the newer worker waits.
      await page.goto(`/route?from=${ORIGIN_ID}&to=${DEST_ID}`, {
        waitUntil: "domcontentloaded",
      });
      await expectRouteResult(page);

      const relaunched = await reopenAfterUpdate(page);
      await context.setOffline(true);
      await relaunched.goto(`/route?from=${ORIGIN_ID}&to=${DEST_ID}`, { waitUntil: "domcontentloaded" });
      await expectRouteResult(relaunched);
      await expect(relaunched.getByTestId("offline-status")).toHaveAttribute("data-phase", "offline-ready");
    } finally {
      fs.writeFileSync(swPath, originalSw);
    }
  });

  test("upgrading from an existing worker purges stale guide caches while preserving offline core @local-only", async ({
    context,
  }) => {
    const page = await context.newPage();
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    await waitForOfflineReady(page);

    await page.goto("/route?from=tajrish&to=tehran-sadeghiyeh", { waitUntil: "domcontentloaded" });
    await expectRouteResult(page);
    const savedTrip = (client: Page) => client.evaluate(() =>
      [localStorage.getItem("route.from"), localStorage.getItem("route.to")]);
    await expect.poll(() => savedTrip(page)).toEqual([ORIGIN_ID, DEST_ID]);

    // Seed caches simulating an older production install (bulk-precached guides
    // inside Serwist's precache, an obsolete build-scoped guide cache, legacy
    // metto-v3, and a guide entry in metto-pages).
    await page.evaluate(async () => {
      const html = () =>
        new Response("<html><body>stale-guide</body></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      const precacheName = (await caches.keys()).find((k) => k.includes("precache"));
      if (precacheName) {
        const precache = await caches.open(precacheName);
        await precache.put("/tehran/stations/tajrish?__WB_REVISION__=oldrev1", html());
        await precache.put("/tehran/lines/1?__WB_REVISION__=oldrev1", html());
      }
      const staleGuides = await caches.open("metto-guides-00000000");
      await staleGuides.put("/tehran/stations/azadegan", html());
      const legacy = await caches.open("metto-v3");
      await legacy.put("/route", html());
      const pages = await caches.open("metto-pages");
      await pages.put("/isfahan/stations/qods", html());
    });

    const swPath = path.join(process.cwd(), "public", "sw.js");
    const originalSw = fs.readFileSync(swPath, "utf8");
    try {
      fs.appendFileSync(swPath, "\n;// e2e simulated upgrade cleanup\n");
      await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      });
      await expect
        .poll(
          async () =>
            page.evaluate(async () => {
              const reg = await navigator.serviceWorker.getRegistration();
              return !!reg?.waiting;
            }),
          { timeout: 30_000 },
        )
        .toBe(true);

      const page2 = await reopenAfterUpdate(page);

      await expect.poll(() => savedTrip(page2)).toEqual([ORIGIN_ID, DEST_ID]);
      // Confirm stale guide caches and removed precache entries were purged.
      const audit = await page2.evaluate(async () => {
        const names = await caches.keys();
        const precacheName = names.find((k) => k.includes("precache"));
        const precacheGuides: string[] = [];
        if (precacheName) {
          const c = await caches.open(precacheName);
          for (const req of await c.keys()) {
            const p = new URL(req.url).pathname;
            if (/^\/[^/]+\/(?:stations|lines)\/[^/]+$/.test(p)) precacheGuides.push(p);
          }
        }
        const pagesGuides: string[] = [];
        if (names.includes("metto-pages")) {
          const c = await caches.open("metto-pages");
          for (const req of await c.keys()) {
            const p = new URL(req.url).pathname;
            if (/^\/[^/]+\/(?:stations|lines)\/[^/]+$/.test(p)) pagesGuides.push(p);
          }
        }
        return {
          hasStaleGuideCache: names.includes("metto-guides-00000000"),
          hasLegacyCache: names.includes("metto-v3"),
          precacheGuides,
          pagesGuides,
        };
      });
      expect(audit).toEqual({
        hasStaleGuideCache: false,
        hasLegacyCache: false,
        precacheGuides: [],
        pagesGuides: [],
      });

      // Core planner still works offline; purged unvisited guide shows explicit fallback.
      await context.setOffline(true);
      // Playwright 1.48 does not always propagate context.setOffline(true) to a
      // newly upgraded service worker target on newer Chromium; fail network
      // fetches inside the upgraded SW so its real offline-fallback path runs.
      const upgradedWorkers = context.serviceWorkers();
      await Promise.all(
        upgradedWorkers.map((worker) =>
          worker.evaluate(() => {
            const g = self as unknown as { __origFetch?: typeof fetch };
            if (!g.__origFetch) {
              g.__origFetch = self.fetch.bind(self);
              self.fetch = () => Promise.reject(new TypeError("Failed to fetch (offline test)"));
            }
          }),
        ),
      );
      try {
        await page2.close();
        const offlinePage = await context.newPage();
        await offlinePage.goto("/route", { waitUntil: "domcontentloaded" });
        await expectRouteResult(offlinePage);
        expect(await savedTrip(offlinePage)).toEqual([ORIGIN_ID, DEST_ID]);
        await offlinePage.goto(`/route?from=${ORIGIN_ID}&to=${DEST_ID}`, { waitUntil: "domcontentloaded" });
        await expectRouteResult(offlinePage);
        await offlinePage.goto("/tehran/stations/tajrish?lang=en", { waitUntil: "domcontentloaded" });
        await expect(offlinePage.locator("#main-content").getByTestId("offline-guide-fallback")).toBeVisible();
        await offlinePage.close();
      } finally {
        await Promise.all(
          upgradedWorkers.map((worker) =>
            worker
              .evaluate(() => {
                const g = self as unknown as { __origFetch?: typeof fetch };
                if (g.__origFetch) {
                  self.fetch = g.__origFetch;
                  delete g.__origFetch;
                }
              })
              .catch(() => {}),
          ),
        );
        await context.setOffline(false);
      }
    } finally {
      fs.writeFileSync(swPath, originalSw);
    }
  });

  test("offline with missing core data shows the setup warning", async ({
    context,
  }) => {
    const upstreamHits = { count: 0 };
    await blockThirdParty(context, upstreamHits);

    const page = await context.newPage();
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    await waitForOfflineReady(page);

    // Simulate a device whose offline download never finished: evict the
    // datasets from every cache while keeping the app shell. Includes the
    // IndexedDB last-known-good timetable (lib/schedule/store.ts) so the
    // dynamic update layer cannot mask missing precache core data.
    await page.evaluate(async () => {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
          if (
            req.url.includes("schedule-data.json") ||
            (req.url.includes("holidays.json") &&
              !req.url.includes("version"))
          ) {
            await cache.delete(req);
          }
        }
      }
      try {
        await new Promise<void>((resolve) => {
          try {
            const del = indexedDB.deleteDatabase("metto-schedule");
            del.onsuccess = () => resolve();
            del.onerror = () => resolve();
            del.onblocked = () => resolve();
          } catch {
            resolve();
          }
        });
      } catch {
        // IndexedDB unavailable — Cache Storage eviction alone suffices.
      }
    });

    await context.setOffline(true);
    await page.close();
    const offlinePage = await context.newPage();
    await offlinePage.goto("/route", { waitUntil: "domcontentloaded" });
    await expect
      .poll(
        async () =>
          offlinePage
            .getByTestId("offline-status")
            .getAttribute("data-phase")
            .then((p) => p ?? "unknown"),
        { timeout: 60_000 },
      )
      .toBe("offline-incomplete");
    await expect(
      offlinePage.getByText("این دستگاه هنوز برای استفاده آفلاین آماده نشده است"),
    ).toBeVisible({ timeout: 15_000 });
    expect(upstreamHits.count).toBe(0);
  });
});
