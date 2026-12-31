import { expect, type Page } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";

// Query the accessible Nearby heading, not hidden copies of prerendered HTML.
// Offline bottom-navigation: tapping static tabs while offline must open
// them via full-document navigation (served from precache), because
// client-side RSC fetches cannot succeed offline. Uses the mobile
// viewport so the bottom tab bar (the reported component) is exercised.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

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

async function pathname(page: Page): Promise<string> {
  return new URL(page.url()).pathname;
}

/** The mobile bottom tab bar (the reported component). */
function bottomNav(page: Page) {
  return page.locator("footer.fixed.bottom-0 nav");
}

function tabLink(page: Page, name: string) {
  return bottomNav(page).getByRole("link", { name, exact: true });
}

const INCOMPLETE_WARNING_FA =
  "این دستگاه هنوز برای استفاده آفلاین آماده نشده است";

/**
 * Settle assertion for an offline full-document navigation on an
 * already-prepared device: the fresh boot must go UNKNOWN (preparing) and
 * then straight to offline-ready — NEVER through offline-incomplete.
 * Samples the phase continuously while waiting so a transient flash of the
 * amber warning state fails the test instead of slipping between polls.
 */
async function expectOfflineReadyWithoutIncompleteFlash(page: Page) {
  const status = page.getByTestId("offline-status");
  await expect
    .poll(
      async () => {
        const p =
          await status.getAttribute("data-phase").then((v) => v ?? "unknown");
        // Structural guard: unknown-vs-missing. Any intermediate
        // offline-incomplete on a prepared device is the real-device bug.
        expect(p).not.toBe("offline-incomplete");
        return p;
      },
      { timeout: 30_000 },
    )
    .toBe("offline-ready");
  // Verified gate actually engaged on this document.
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __mettoOffline?: Record<string, unknown> })
          .__mettoOffline,
    ),
  ).toMatchObject({ readinessVerified: true });
  // And the amber warning never rendered (grace + gate combined).
  await expect(page.getByText(INCOMPLETE_WARNING_FA)).toHaveCount(0);
}

test.describe("Offline bottom navigation", () => {
  test("Route → Map → Stations → Nearby → Route all open offline", async ({
    context,
  }) => {
    const page = await context.newPage();
    // Navigation assertions need an operating journey, independent of run time.
    await page.clock.setFixedTime(new Date("2026-09-07T10:00:00+03:30"));
    await page.goto("/route?from=ahang&to=aliabad", {
      waitUntil: "domcontentloaded",
    });
    await waitForOfflineReady(page);
    await expectRouteResult(page);

    // The Route tab preserves the query in both modes.
    const routeHref = await tabLink(page, "مسیر").getAttribute("href");
    expect(routeHref).toContain("from=ahang");
    expect(routeHref).toContain("to=aliabad");

    await context.setOffline(true);

    // Transition guard: collect every readiness snapshot logged while
    // offline. No document in this cycle may ever report offline-incomplete.
    const offlineLogs: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "debug" && msg.text().includes("[metto Offline]")) {
        offlineLogs.push(msg.text());
      }
    });

    // Mechanism guard: offline taps must not issue client-side *navigation*
    // RSC requests at all (they are what used to abort the transition).
    // Link prefetch requests also carry `RSC: 1` (plus
    // `Next-Router-Prefetch`) — those stay allowed and are excluded here.
    const navRscRequests: string[] = [];
    page.on("request", (req) => {
      // catch(): header reads reject for requests torn down mid-flight;
      // an unhandled rejection would fail the test spuriously.
      void Promise.all([
        req.headerValue("rsc"),
        req.headerValue("next-router-prefetch"),
      ])
        .then(([rsc, prefetch]) => {
          if (rsc !== null && prefetch === null) navRscRequests.push(req.url());
        })
        .catch(() => {});
    });

    await tabLink(page, "نقشه").click();
    await expect.poll(() => pathname(page), { timeout: 30_000 }).toBe("/map");
    await expect(
      page.locator('[aria-label="Metro on real map"]'),
    ).toBeVisible({ timeout: 30_000 });
    await expectOfflineReadyWithoutIncompleteFlash(page);

    await tabLink(page, "ایستگاه‌ها").click();
    await expect.poll(() => pathname(page), { timeout: 30_000 }).toBe(
      "/stations",
    );
    await expect(
      page.locator('input[placeholder="جستجوی ایستگاه…"]:visible'),
    ).toBeVisible({ timeout: 30_000 });
    await expectOfflineReadyWithoutIncompleteFlash(page);

    await tabLink(page, "نزدیک من").click();
    await expect.poll(() => pathname(page), { timeout: 30_000 }).toBe(
      "/nearby",
    );
    await expect(
      page.getByRole("heading", { name: "موقعیت شما", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expectOfflineReadyWithoutIncompleteFlash(page);

    // Back to Route: same href semantics as online, route state intact.
    await tabLink(page, "مسیر").click();
    await expect.poll(() => pathname(page), { timeout: 30_000 }).toBe("/route");
    expect(new URL(page.url()).searchParams.get("from")).toBe("ahang");
    expect(new URL(page.url()).searchParams.get("to")).toBe("aliabad");
    await expectRouteResult(page);
    await expectOfflineReadyWithoutIncompleteFlash(page);
    // Flush any in-flight header reads, then assert zero navigation RSC.
    await page.waitForTimeout(1000);
    expect(navRscRequests).toEqual([]);
    // No document in the whole offline cycle ever entered the warning state.
    expect(
      offlineLogs.filter((l) => l.includes("offline-incomplete")),
    ).toEqual([]);

    await context.setOffline(false);
  });

  test("modifier clicks keep normal browser semantics offline", async ({
    context,
  }) => {
    const page = await context.newPage();
    // Navigation assertions need an operating journey, independent of run time.
    await page.clock.setFixedTime(new Date("2026-09-07T10:00:00+03:30"));
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    await waitForOfflineReady(page);
    await context.setOffline(true);

    // Ctrl-click must NOT trigger the offline document navigation on this
    // page: the current tab stays put (the browser handles the new tab).
    await tabLink(page, "نقشه").click({ modifiers: ["Control"] });
    await page.waitForTimeout(2000);
    expect(await pathname(page)).toBe("/route");
    // Clean up any tab the browser opened for the modifier click.
    for (const p of context.pages()) {
      if (p !== page) await p.close();
    }

    await context.setOffline(false);
  });

  test("cold query navigations serve their canonical precached document", async ({
    context,
  }) => {
    // Truly cold: only `/` is ever loaded online. In particular NO
    // query-bearing document may be warmed into `metto-pages` first.
    const page = await context.newPage();
    // Navigation assertions need an operating journey, independent of run time.
    await page.clock.setFixedTime(new Date("2026-09-07T10:00:00+03:30"));
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    await waitForOfflineReady(page);

    // Canonical static documents exist ONLY because of precache…
    const precachedPaths: string[] = await page.evaluate(async () => {
      const found = new Set<string>();
      for (const name of await caches.keys()) {
        if (!name.includes("precache")) continue;
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
          found.add(new URL(req.url).pathname);
        }
      }
      return [...found].sort();
    });
    for (const p of ["/", "/route", "/map", "/stations", "/nearby"]) {
      expect(precachedPaths).toContain(p);
    }

    // …while query-specific versions are absent from the runtime cache.
    const warmedQueryDocs: string[] = await page.evaluate(async () => {
      const out: string[] = [];
      try {
        const cache = await caches.open("metto-pages");
        for (const req of await cache.keys()) {
          const u = new URL(req.url);
          if (u.search.length > 0) out.push(u.pathname + u.search);
        }
      } catch {
        // Cache may not exist yet — equally cold.
      }
      return out;
    });
    expect(warmedQueryDocs).toEqual([]);

    // Create route context WITHOUT navigating: combobox selection updates
    // tab hrefs client-side to arbitrary (non-hardcoded) values.
    // Trigger names come from the associated <label>s (مبدأ/مقصد), not the
    // placeholder content; dropdown items are role=option since #44.
    await page
      .getByRole("button", { name: "مبدأ", exact: true })
      .first()
      .click();
    await page.getByRole("combobox", { name: "ایستگاه یا نام مکان…", exact: true }).first().fill("تجریش");
    await page.getByRole("listbox").getByRole("option", { name: /تجریش/ }).first().click();
    await expect(page).toHaveURL(/from=tajrish/, { timeout: 15_000 });
    await page
      .getByRole("button", { name: "مقصد", exact: true })
      .first()
      .click();
    await page.getByRole("combobox", { name: "ایستگاه یا نام مکان…", exact: true }).first().fill("تهران (صادقیه)");
    await page.getByRole("listbox").getByRole("option", { name: /تهران/ }).first().click();
    const mapHref =
      (await tabLink(page, "نقشه").getAttribute("href")) ?? "";
    expect(mapHref).toContain("from=tajrish");
    expect(mapHref).toContain("to=tehran-sadeghiyeh");
    await expectRouteResult(page);

    // Offline from here on. Track fatal document failures + RSC fallback.
    const failedDocs: string[] = [];
    page.on("requestfailed", (req) => {
      if (req.resourceType() === "document") failedDocs.push(req.url());
    });
    const navRscRequests: string[] = [];
    page.on("request", (req) => {
      // catch(): header reads reject for requests torn down mid-flight;
      // an unhandled rejection would fail the test spuriously.
      void Promise.all([
        req.headerValue("rsc"),
        req.headerValue("next-router-prefetch"),
      ])
        .then(([rsc, prefetch]) => {
          if (rsc !== null && prefetch === null) navRscRequests.push(req.url());
        })
        .catch(() => {});
    });
    await context.setOffline(true);

    // Map with query → Map HTML (never Route HTML), query intact.
    await tabLink(page, "نقشه").click();
    await expect.poll(() => pathname(page), { timeout: 30_000 }).toBe("/map");
    expect(new URL(page.url()).searchParams.get("from")).toBe("tajrish");
    expect(new URL(page.url()).searchParams.get("to")).toBe(
      "tehran-sadeghiyeh",
    );
    await expect(
      page.locator('[aria-label="Metro on real map"]'),
    ).toBeVisible({ timeout: 30_000 });

    // Stations with query → Stations HTML.
    await tabLink(page, "ایستگاه‌ها").click();
    await expect.poll(() => pathname(page), { timeout: 30_000 }).toBe(
      "/stations",
    );
    expect(new URL(page.url()).searchParams.get("from")).toBe("tajrish");
    await expect(
      page.locator('input[placeholder="جستجوی ایستگاه…"]:visible'),
    ).toBeVisible({ timeout: 30_000 });

    // Nearby with query → Nearby HTML.
    await tabLink(page, "نزدیک من").click();
    await expect.poll(() => pathname(page), { timeout: 30_000 }).toBe(
      "/nearby",
    );
    expect(new URL(page.url()).searchParams.get("to")).toBe(
      "tehran-sadeghiyeh",
    );
    await expect(
      page.getByRole("heading", { name: "موقعیت شما", exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    // Route with query → Route HTML.
    await tabLink(page, "مسیر").click();
    await expect.poll(() => pathname(page), { timeout: 30_000 }).toBe("/route");
    await expectRouteResult(page);

    // Cold arbitrary combo incl. junk param → canonical Nearby HTML,
    // full requested URL preserved.
    await page.goto(
      "/nearby?from=tajrish&to=tehran-sadeghiyeh&x=1",
      { waitUntil: "domcontentloaded" },
    );
    await expect(
      page.getByRole("heading", { name: "موقعیت شما", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    expect(page.url()).toContain("x=1");

    // City aliases and the combined view also use cold canonical documents.
    await page.getByRole("combobox", { name: "انتخاب شهر", exact: true }).click();
    await page.getByRole("option", { name: "همهٔ شهرها", exact: true }).click();
    await expect(page).toHaveURL(/\/cities\/nearby\?lang=fa/);
    // Next can also keep a hidden streamed copy outside the active main.
    const explorer = page.getByRole("main").getByTestId("city-explorer");
    await expect(explorer).toBeVisible();
    await expect(explorer.getByRole("heading", { name: "همهٔ شهرها · نزدیک من", exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "انتخاب شهر", exact: true }).click();
    await page.getByRole("option", { name: "تهران", exact: true }).click();
    await expect(page).toHaveURL(/\/tehran\/nearby\?lang=fa/);
    await expect(page.getByRole("heading", { name: "موقعیت شما", exact: true })).toBeVisible();

    await page.waitForTimeout(1000);
    expect(failedDocs).toEqual([]);
    expect(navRscRequests).toEqual([]);

    await context.setOffline(false);
  });
});

test("prepared app navigates locally even when network is unusable but reports online", async ({ page, context }) => {
  await page.clock.setFixedTime(new Date("2026-09-07T10:00:00+03:30"));
  await page.goto("/route?from=ahang&to=aliabad");
  await waitForOfflineReady(page);
  await expectRouteResult(page);
  await context.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true }));
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true }));
  await context.setOffline(true);
  const rsc: string[] = [];
  page.on("request", req => {
    if (new URL(req.url()).searchParams.has("_rsc")) rsc.push(req.url());
  });
  await tabLink(page, "ایستگاه‌ها").click();
  await expect(page.getByRole("heading", { name: "ایستگاه‌های مترو تهران" })).toBeVisible();
  const stationSearch = page.getByLabel("جستجوی ایستگاه…");
  try {
    // The hosted failure resolved to one connected input by the immediate
    // diagnostic. Wait for the new document's client readiness rather
    // than typing into transient streamed markup. Still require exactly
    // one raw labelled input (not just the first visible match).
    await waitForOfflineReady(page);
    await expect.poll(() => page.evaluate(() => window.__mettoOffline?.readinessVerified)).toBe(true);
    await expect(stationSearch).toHaveCount(1);
    await expect(stationSearch).toBeVisible();
    await stationSearch.fill("تجریش");
  } catch (error) {
    // Preserve the strict locator failure; record whether duplicate copies
    // were hidden by streaming/Suspense, outside main, or actually visible.
    const copies = await stationSearch.evaluateAll(elements => elements.map(el => ({
      tag: el.tagName,
      visible: el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden",
      hiddenAncestor: Boolean(el.closest("[hidden], [aria-hidden='true'], [inert]")),
      withinMain: Boolean(el.closest("main")),
      connected: el.isConnected,
    }))).catch(() => null);
    console.error("Offline station search diagnostic:", JSON.stringify(copies));
    throw error;
  }
  await expect(page.getByRole("link", { name: "جزئیات ایستگاه تجریش", exact: true })).toBeVisible();
  await tabLink(page, "مسیر").click();
  await expectRouteResult(page);
  expect(new URL(page.url()).searchParams.get("from")).toBe("ahang");
  expect(new URL(page.url()).searchParams.get("to")).toBe("aliabad");
  await page.getByRole("combobox", { name: "انتخاب شهر", exact: true }).click();
  await page.getByRole("option", { name: "همهٔ شهرها", exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/cities/route");
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);
  expect(rsc).toEqual([]);
});
