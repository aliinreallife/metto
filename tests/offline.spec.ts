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
      const boxes: Array<{ y: number; height: number }> = [];
      for (const testid of ["map-offline-banner", "map-place-card"]) {
        const loc = page.getByTestId(testid);
        const count = await loc.count();
        for (let i = 0; i < count; i++) {
          const box = await loc.nth(i).boundingBox();
          // Only consider actually rendered cards.
          if (box && box.height > 0) boxes.push(box);
        }
      }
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

  // Local-only: replace the actual served worker while an old document
  // remains open. Never mutate a remote preview deployment.
  test("installed app updates without reloading an active route @local-only", async ({ context }) => {
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date("2026-09-07T10:00:00+03:30"));
    await page.goto(`/route?from=${ORIGIN_ID}&to=${DEST_ID}`);
    await waitForOfflineReady(page);
    await expectRouteResult(page);
    const swPath = path.join(process.cwd(), "public", "sw.js");
    const originalSw = fs.readFileSync(swPath, "utf8");
    await page.evaluate(() => {
      (window as unknown as { __updateProbe?: number }).__updateProbe = 1;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        (window as unknown as { __controllerChanged?: boolean }).__controllerChanged = true;
      }, { once: true });
    });
    try {
      fs.appendFileSync(swPath, "\n;// e2e simulated release\n");
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
      await expect.poll(() => page.evaluate(() => (window as unknown as { __controllerChanged?: boolean }).__controllerChanged), { timeout: 60_000 }).toBe(true);
      await expect(page.getByTestId("offline-status")).toHaveAttribute("data-update-available", "true");
      expect(await page.evaluate(() => (window as unknown as { __updateProbe?: number }).__updateProbe)).toBe(1);
      await expectRouteResult(page);
      // The explicit refresh is safe even after going offline: the complete
      // new worker already controls the page and preserves the requested URL.
      await context.setOffline(true);
      await page.getByRole("button", { name: "تازه‌سازی", exact: true }).click();
      await expectRouteResult(page);
      await expect(page.getByTestId("offline-status")).toHaveAttribute("data-update-available", "false");
      expect(new URL(page.url()).searchParams.get("from")).toBe(ORIGIN_ID);
      expect(new URL(page.url()).searchParams.get("to")).toBe(DEST_ID);
    } finally {
      await context.setOffline(false);
      fs.writeFileSync(swPath, originalSw);
    }
  });

  test("legacy offline shell receives new line cards without closing old tabs @local-only", async ({ context }) => {
    const page = await context.newPage();
    const swPath = path.join(process.cwd(), "public", "sw.js");
    const originalSw = fs.readFileSync(swPath, "utf8");
    // A deliberately old controller with no update protocol, an old
    // directory document and an obsolete Next chunk in its precache.
    const legacyWorker = `
self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open("serwist-precache-v2-" + self.registration.scope);
  await cache.put("/stations", new Response('<html><body><h1>Old offline directory</h1></body></html>', {headers: {"Content-Type":"text/html"}}));
  await cache.put("/_next/static/chunks/legacy-metto-test.js", new Response("legacy-chunk", {headers: {"Content-Type":"application/javascript"}}));
  await self.skipWaiting();
})()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  if (new URL(event.request.url).pathname === "/stations") {
    event.respondWith(caches.match("/stations"));
  }
});
`;
    try {
      fs.writeFileSync(swPath, legacyWorker);
      await page.goto("/robots.txt");
      await page.evaluate(async () => { await navigator.serviceWorker.register("/sw.js", {scope:"/", updateViaCache:"none"}); });
      await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      await page.goto("/stations");
      await expect(page.getByRole("heading", { name: "Old offline directory" })).toBeVisible();
      await page.evaluate(() => {
        localStorage.setItem("lang", "en");
        localStorage.setItem("route.from", "ahang");
        (window as unknown as { __legacyProbe?: boolean }).__legacyProbe = true;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          (window as unknown as { __controllerChanged?: boolean }).__controllerChanged = true;
        }, { once: true });
      });
      // A failed replacement install must never displace the legacy
      // controller, even when it requests early activation.
      fs.writeFileSync(swPath, originalSw + '\n;self.addEventListener("install", e => e.waitUntil(Promise.reject(new Error("simulated interrupted install"))));\n');
      await page.evaluate(async () => {
        const reg = (await navigator.serviceWorker.getRegistration())!;
        const failed = new Promise<void>(resolve => {
          reg.addEventListener("updatefound", () => {
            const worker = reg.installing!;
            const check = () => { if (worker.state === "redundant") resolve(); };
            worker.addEventListener("statechange", check);
            check();
          }, { once: true });
        });
        await reg.update().catch(() => {});
        await failed;
      });
      expect(await page.evaluate(() => (window as unknown as { __controllerChanged?: boolean }).__controllerChanged)).toBeUndefined();
      await context.setOffline(true);
      await page.reload();
      await expect(page.getByRole("heading", { name: "Old offline directory" })).toBeVisible();
      await context.setOffline(false);
      await page.evaluate(() => {
        (window as unknown as { __legacyProbe?: boolean }).__legacyProbe = true;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          (window as unknown as { __controllerChanged?: boolean }).__controllerChanged = true;
        }, { once: true });
      });
      fs.writeFileSync(swPath, originalSw);
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
      await expect.poll(() => page.evaluate(() => (window as unknown as { __controllerChanged?: boolean }).__controllerChanged), { timeout: 90_000 }).toBe(true);
      await expect(page.getByRole("heading", { name: "Old offline directory" })).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { __legacyProbe?: boolean }).__legacyProbe)).toBe(true);
      await context.setOffline(true);
      expect(await page.evaluate(async () => (await fetch("/_next/static/chunks/legacy-metto-test.js?dpl=dpl_old")).text())).toBe("legacy-chunk");
      await page.goto("/stations?lang=en");
      await expect(page.getByTestId("network-line-card")).toHaveCount(7);
      await expect(page.getByRole("heading", { name: "Tehran metro stations" })).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem("route.from"))).toBe("ahang");
      await page.getByTestId("network-line-card").first().click();
      await expect(page.getByTestId("line-station-timeline")).toBeVisible();
    } finally {
      await context.setOffline(false);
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
