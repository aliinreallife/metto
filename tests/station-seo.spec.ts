import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Station guides are part of Metto's original app structure, not a second website.
test.describe("station details within the app", () => {
  test("a station guide shares the app chrome, useful content and schema", async ({ page }) => {
    await page.goto("/tehran/stations/tajrish", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "ایستگاه مترو تجریش" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "مسیریابی و نقشه" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "موقعیت در خط" })).toBeVisible();
    await expect(page.getByRole("group", { name: "جهت‌های حرکت روی خط" }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "حرکت‌های بعدی" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "برنامه حرکت" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "مسیر صفحه" })).toBeVisible();
    await expect(page.getByRole("link", { name: "مترو تهران", exact: true })).toBeVisible();
    await expect(page).toHaveTitle(/تجریش تهران.*خط ۱/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href", "https://metto.ir/tehran/stations/tajrish",
    );
    await expect(page.locator("footer.fixed.bottom-0")).toHaveCount(1);
    await expect(page.getByRole("link", { name: "مسیریابی به این ایستگاه" }))
      .toHaveAttribute("href", "/route?to=tajrish&lang=fa");
    await expect(page.getByRole("link", { name: "نمایش روی نقشهٔ متو" }))
      .toHaveAttribute("href", "/map?station=tajrish&lang=fa");

    const types = await page.locator('script[type="application/ld+json"]').evaluateAll(scripts =>
      scripts.flatMap(script => {
        try {
          const value = JSON.parse(script.textContent ?? "null");
          return (Array.isArray(value) ? value : [value]).map(item => item?.["@type"]);
        } catch { return []; }
      }));
    expect(types).toContain("BreadcrumbList");
    expect(types).toContain("SubwayStation");
    expect(types).toContain("WebPage");
  });

  test("Tehran tab aliases keep working but consistently nominate root canonicals", async ({ page }) => {
    for (const view of ["route", "map", "stations", "nearby"]) {
      await page.goto(`/tehran/${view}`, { waitUntil: "domcontentloaded" });
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href", `https://metto.ir/${view}`,
      );
    }
    // The Tehran city landing remains its own page, not a duplicate app tab.
    await page.goto("/tehran", { waitUntil: "domcontentloaded" });
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href", "https://metto.ir/tehran",
    );
  });

  test("original stations tab opens the station and has a reliable way back", async ({ page }) => {
    await page.goto("/stations", { waitUntil: "load" });
    // Prove the original interactive tab has hydrated before testing its
    // click handler. A DOM-only initial render can race SW startup.
    await page.locator("main input").first().fill("تجریش");
    await expect(page.getByRole("link", { name: "جزئیات ایستگاه آزادگان" })).toHaveCount(0);
    const details = page.getByRole("link", { name: "جزئیات ایستگاه تجریش" });
    await expect(details).toBeVisible();
    await details.click();
    await expect(page).toHaveURL(/\/tehran\/stations\/tajrish$/);
    await expect(page.getByRole("heading", { name: "ایستگاه مترو تجریش" })).toBeVisible();

    await page.getByRole("link", { name: "بازگشت به ایستگاه‌ها" }).click();
    await expect(page).toHaveURL(/\/stations\?lang=fa$/);
    await expect(page.getByRole("heading", { name: "ایستگاه‌های مترو تهران" })).toHaveCount(1);
  });

  test("uses verified Azadegan amenities and the real full timetable", async ({ page }) => {
    await page.goto("/tehran/stations/azadegan", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "ایستگاه مترو آزادگان" })).toBeVisible();
    await expect(page.getByRole("link", { name: "مترو تهران", exact: true })).toHaveAttribute(
      "href", "/tehran?lang=fa",
    );
    await expect(page.getByText("پارکینگ دوچرخه")).toBeVisible();
    await expect(page.getByText("پلیس مترو")).toBeVisible();
    await expect(page.getByText("سرویس بهداشتی")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "نعمت آباد" })).toBeVisible();

    await page.getByRole("button", { name: "شنبه تا چهارشنبه" }).click();
    await expect(page.getByText("۱۴۶", { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: /نمایش برنامه کامل/ }).click();
    await expect(page.getByText("۵:۳۰", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("۲۲:۰۰", { exact: true }).first()).toBeVisible();
  });

  test("honors existing English language support on station pages", async ({ page }) => {
    await page.goto("/tehran/stations/azadegan?lang=en", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Azadegan Metro Station" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sat–Wed" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Route to this station" })).toBeVisible();
  });

  test("prerenders station-specific timetable data without requiring JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.goto("/tehran/stations/azadegan", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "ایستگاه مترو آزادگان" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "برنامه حرکت" })).toBeVisible();
      const content = await page.getByRole("heading", { name: "برنامه حرکت" })
        .locator("xpath=..").locator("xpath=..").innerText();
      expect(content).toMatch(/۱۴۶|۱۰۸|۹۸/);
    } finally {
      await context.close();
    }
  });

  for (const station of [
    { city: "isfahan", id: "qods", name: "قدس", cityName: "اصفهان", pattern: "شنبه تا پنجشنبه", terminal: "دفاع مقدس" },
    { city: "tabriz", id: "el-goli", name: "ائل‌گلی", cityName: "تبریز", pattern: "روزهای عادی", terminal: "نور" },
  ]) {
    test(`${station.city} station uses the same template and actual timetable`, async ({ page }) => {
    await page.goto(`/${station.city}/stations/${station.id}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: `ایستگاه مترو ${station.name}` })).toBeVisible();
    await expect(page.getByRole("link", { name: `مترو ${station.cityName}`, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "موقعیت در خط" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "حرکت‌های بعدی" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "برنامه حرکت" })).toBeVisible();
    await expect(page.getByRole("button", { name: station.pattern })).toBeVisible();
    await expect(page.getByRole("link", { name: "مسیریابی به این ایستگاه" }))
      .toHaveAttribute("href", `/${station.city}/route?to=${encodeURIComponent(`${station.city}:station:${station.id}`)}&lang=fa`);
    await expect(page.getByRole("link", { name: "نمایش روی نقشهٔ متو" }))
      .toHaveAttribute("href", `/${station.city}/map?station=${encodeURIComponent(`${station.city}:station:${station.id}`)}&lang=fa`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href", `https://metto.ir/${station.city}/stations/${station.id}`,
    );
    // The timetable button is server-rendered before its click handler is ready.
    const departures = page.getByRole("region", { name: "حرکت‌های بعدی", exact: true });
    await expect(departures).toBeVisible();
    await expect(departures).not.toContainText("در حال بررسی حرکت‌های امروز...");
    await page.getByRole("button", { name: /نمایش برنامه کامل/ }).click();
    await expect(page.getByRole("button", { name: /بستن برنامه کامل/ })).toBeVisible();
    await expect(page.getByTestId("line-direction-after").getByText(station.terminal)).toBeVisible();
    });
  }

  test("line destinations occupy opposite sides in RTL and LTR", async ({ page }) => {
    await page.goto("/tabriz/stations/sahand", { waitUntil: "domcontentloaded" });
    const before = page.getByTestId("line-direction-before");
    const after = page.getByTestId("line-direction-after");
    await expect(before.getByText("ائل‌گلی")).toBeVisible();
    await expect(after.getByText("نور")).toBeVisible();
    const faBefore = await before.boundingBox();
    const faAfter = await after.boundingBox();
    expect(faBefore && faAfter && faBefore.x > faAfter.x).toBeTruthy();

    await page.goto("/tabriz/stations/sahand?lang=en", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("line-direction-before").getByText("El Goli")).toBeVisible();
    await expect(page.getByTestId("line-direction-after").getByText("Noor")).toBeVisible();
    const enBefore = await page.getByTestId("line-direction-before").boundingBox();
    const enAfter = await page.getByTestId("line-direction-after").boundingBox();
    expect(enBefore && enAfter && enBefore.x < enAfter.x).toBeTruthy();
  });

  test("other timed cities expose HTML timetable facts even without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      for (const [city, id, name] of [
        ["isfahan", "qods", "قدس"],
        ["tabriz", "el-goli", "ائل‌گلی"],
      ]) {
        const page = await context.newPage();
        await page.goto(`/${city}/stations/${id}`, { waitUntil: "domcontentloaded" });
        await expect(page.getByRole("heading", { name: `ایستگاه مترو ${name}` })).toBeVisible();
        await expect(page.getByRole("heading", { name: "برنامه حرکت" })).toBeVisible();
        await expect(page.getByText("تعداد حرکت")).toBeVisible();
        await page.close();
      }
    } finally {
      await context.close();
    }
  });

  test("city station listings expose crawlable links without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      for (const { city, id } of [
        { city: "isfahan", id: "qods" },
        { city: "tabriz", id: "el-goli" },
      ]) {
        const page = await context.newPage();
        await page.goto(`/${city}/stations`, { waitUntil: "domcontentloaded" });
        await expect(page.locator(`a[href="/${city}/stations/${id}"]`).first()).toBeAttached();
        await page.close();
      }
    } finally {
      await context.close();
    }
  });

  test("untimed Mashhad stations are not falsely published with train schedules", async ({ request }) => {
    const response = await request.get("/mashhad/stations/koohsangi");
    expect(response.status()).toBe(404);
  });

  test("fresh offline installation skips bulk guide precaching, caches visited guides, and shows explicit fallback for unvisited guides", async ({ page, context }) => {
    await page.goto("/stations?lang=en", { waitUntil: "load" });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 120_000 }).toBe(true);
    await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 120_000 });

    // Clean install must NOT bulk-precache the ~194 station/line guides.
    const precachedGuides = await page.evaluate(async () => {
      const found: string[] = [];
      for (const name of await caches.keys()) {
        if (!name.includes("precache")) continue;
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
          const p = new URL(req.url).pathname;
          if (/^\/[^/]+\/(?:stations|lines)\/[^/]+$/.test(p)) found.push(p);
        }
      }
      return found;
    });
    expect(precachedGuides).toEqual([]);

    // Visit one station guide and one line guide online so they enter the
    // build-scoped visited-guide cache (canonical pathname, query-stripped).
    await page.getByLabel(/Search stations/).fill("Tajrish");
    await page.getByRole("link", { name: "Station details: Tajrish", exact: true }).click();
    await expect(page).toHaveURL(/\/tehran\/stations\/tajrish$/);
    await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
    await page.getByTestId("station-line-badges").getByRole("link", { name: "View Line 1", exact: true }).click();
    await expect(page).toHaveURL(/\/tehran\/lines\/1\?lang=en$/);
    await expect(page.getByRole("heading", { name: "Tehran Metro Line 1" })).toBeVisible();

    // Go offline: visited guides open in both EN and FA from the canonical cache.
    await context.setOffline(true);
    await page.goto("/tehran/stations/tajrish?lang=en");
    await expect(page.getByRole("heading", { name: "Tajrish Metro Station" })).toBeVisible();
    await expect(page.locator("#station-timetable")).toBeVisible();
    await page.goto("/tehran/stations/tajrish?lang=fa");
    await expect(page.getByRole("heading", { name: "ایستگاه مترو تجریش" })).toBeVisible();
    await page.goto("/tehran/lines/1?lang=en");
    await expect(page.getByRole("heading", { name: "Tehran Metro Line 1" })).toBeVisible();

    // Unvisited station guide offline -> explicit bilingual fallback keeping URL + working offline links.
    await page.goto("/isfahan/stations/qods?lang=en");
    expect(new URL(page.url()).pathname).toBe("/isfahan/stations/qods");
    const fallback = page.locator("#main-content").getByTestId("offline-guide-fallback");
    await expect(fallback).toBeVisible();
    await expect(fallback.getByRole("heading", { name: /isn't saved offline yet/i })).toBeVisible();
    await expect(fallback).toContainText("Qods");
    await expect(fallback.getByRole("button", { name: "Try again" })).toBeVisible();
    const enAudit = await new AxeBuilder({ page }).analyze();
    expect(enAudit.violations.filter(v => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    await fallback.getByRole("link", { name: "Open stations list" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/isfahan/stations");

    // Unvisited line guide offline (FA) -> explicit Persian fallback.
    await page.goto("/tehran/lines/5?lang=fa");
    expect(new URL(page.url()).pathname).toBe("/tehran/lines/5");
    const faFallback = page.locator("#main-content").getByTestId("offline-guide-fallback");
    await expect(faFallback).toBeVisible();
    await expect(faFallback.getByRole("heading", { name: /هنوز آفلاین ذخیره نشده/ })).toBeVisible();
    const faAudit = await new AxeBuilder({ page }).analyze();
    expect(faAudit.violations.filter(v => v.impact === "serious" || v.impact === "critical")).toEqual([]);

    // From the precached Stations directory offline, clicking an unvisited line card
    // uses the in-page line filter fallback (no broken navigation).
    await page.goto("/stations?lang=en");
    await page.getByTestId("network-line-grid").locator('a[href="/tehran/lines/5?lang=en"]').click();
    await expect(page.getByRole("button", { name: "Line 5", exact: true })).toHaveAttribute("aria-pressed", "true");

    await context.setOffline(false);
  });
});
