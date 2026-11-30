import { expect, test } from "@playwright/test";

// Google's sitelinks are automatically chosen. These assertions protect the
// site signals Google can use: a unique page H1, a meaningful page title,
// and real internal links with descriptive, visible anchor text.
test.describe("descriptive site links", () => {
  test("every Tehran app tab has its own H1 and meaningful title without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      for (const { path, heading, title } of [
        { path: "/route", heading: "مسیریاب مترو تهران با زمان رسیدن", title: /مسیریاب مترو تهران.*قطار بعدی/ },
        { path: "/stations", heading: "ایستگاه‌های مترو تهران", title: /ایستگاه‌های مترو تهران.*امکانات/ },
        { path: "/nearby", heading: "نزدیک‌ترین ایستگاه مترو به من", title: /نزدیک‌ترین ایستگاه مترو به من/ },
        { path: "/map", heading: "نقشه مترو تهران", title: /نقشه مترو تهران.*خطوط/ },
      ]) {
        const page = await context.newPage();
        const response = await page.goto(path, { waitUntil: "domcontentloaded" });
        expect(response?.status()).toBe(200);
        await expect(page).toHaveTitle(title);
        await expect(page.locator("header h1")).toHaveCount(0);
        const mainHeading = page.getByRole("heading", { level: 1, includeHidden: true });
        await expect(mainHeading).toHaveCount(1);
        await expect(mainHeading).toHaveText(heading);
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
          "href", `https://metto.ir${path}`,
        );
        for (const tab of ["/route", "/map", "/stations", "/nearby"]) {
          await expect(page.locator(`nav a[href="${tab}"]`).first()).toBeAttached();
        }
        await page.close();
      }
    } finally {
      await context.close();
    }
  });

  test("the landing links visibly and directly to canonical, descriptively named tabs", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const footer = page.locator("footer").last();
      for (const { label, href } of [
        { label: "مسیریابی مترو تهران", href: "/route" },
        { label: "ایستگاه‌های مترو تهران", href: "/stations" },
        { label: "نزدیک‌ترین ایستگاه مترو تهران", href: "/nearby" },
        { label: "نقشه مترو تهران", href: "/map" },
      ]) {
        const link = footer.locator("a[href]").filter({ hasText: label });
        await expect(link).toHaveCount(1);
        await expect(link).toHaveAttribute("href", href);
      }
      for (const city of ["tehran", "isfahan", "tabriz", "mashhad"]) {
        const response = await context.request.get("/" + city);
        if (city === "mashhad" && response.status() === 404) continue;
        expect(response.status()).toBe(200);
        await expect(footer.locator(`a[href="/${city}"]`)).toBeAttached();
      }
      // City-specific landing footers still link to that city's own tabs.
      await page.goto("/isfahan", { waitUntil: "domcontentloaded" });
      await expect(page.locator("footer").last().locator("a[href]").filter({
        hasText: "نقشه مترو اصفهان",
      })).toHaveAttribute("href", "/isfahan/map");
    } finally {
      await context.close();
    }
  });

  test("planner and map titles remain informative after client hydration", async ({ page }) => {
    await page.goto("/route", { waitUntil: "load" });
    await expect(page).toHaveTitle("مسیریاب مترو تهران | محاسبه زمان سفر و قطار بعدی | متو");
    await expect(page.locator("header h1")).toHaveCount(0);
    await page.goto("/map", { waitUntil: "load" });
    await expect(page).toHaveTitle("نقشه مترو تهران آنلاین | خطوط و ایستگاه‌ها | متو");
    await expect(page.locator("header h1")).toHaveCount(0);
  });
});

test("public station guides in the sitemap are linked by their canonical station lists without JavaScript", async ({ browser, request }) => {
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBeTruthy();
  const xml = await sitemap.text();
  const paths = [...xml.matchAll(/<loc>https:\/\/metto\.ir(\/(?:tehran|isfahan|tabriz)\/stations\/[^<]+)<\/loc>/g)].map(match => match[1]);
  expect(paths.length).toBeGreaterThan(100);
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    for (const city of ["tehran", "isfahan", "tabriz"]) {
      const expected = paths.filter(path => path.startsWith(`/${city}/`));
      if (!expected.length) continue;
      const response = await page.goto(city === "tehran" ? "/stations" : `/${city}/stations`, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      const actual = await page.locator("a[href]").evaluateAll(anchors => anchors.map(a => new URL((a as HTMLAnchorElement).href).pathname));
      expect(expected.filter(path => !actual.includes(path)), city + " missing station links").toEqual([]);
    }
  } finally { await context.close(); }
});

test("regional route and map HTML has a unique heading, descriptive title and canonical links", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    for (const city of ["isfahan", "tabriz", "mashhad"]) {
      for (const view of ["route", "map"]) {
        const response = await page.goto(`/${city}/${view}`, { waitUntil: "domcontentloaded" });
        if (city === "mashhad" && response?.status() === 404) continue;
        expect(response?.status()).toBe(200);
        await expect(page.getByRole("heading", { level: 1, includeHidden: true })).toHaveCount(1);
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://metto.ir/${city}/${view}`);
        await expect(page.locator(`nav a[href="/${city}/stations"]`).first()).toBeAttached();
        if (city === "mashhad") await expect(page).not.toHaveTitle(/محاسبه زمان سفر|قطار بعدی/);
      }
    }
  } finally { await context.close(); }
});

test("line guides are discoverable, useful without JavaScript and correctly canonicalized", async ({ browser, request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  const paths = [...xml.matchAll(/<loc>https:\/\/metto\.ir(\/[^/]+\/lines\/\d+)<\/loc>/g)].map(match => match[1]);
  expect(paths).toContain("/tehran/lines/5");
  expect(paths).toContain("/isfahan/lines/1");
  expect(paths).toContain("/tabriz/lines/1");
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    for (const city of [...new Set(paths.map(path => path.split("/")[1]))]) {
      await page.goto("/" + city, { waitUntil: "domcontentloaded" });
      for (const path of paths.filter(path => path.startsWith("/" + city + "/"))) {
        await expect(page.locator(`footer a[href="${path}"]`)).toBeAttached();
      }
    }
    for (const path of paths) {
      const response = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://metto.ir" + path);
      expect(await page.locator("main ol li").count()).toBeGreaterThan(1);
      if (path.startsWith("/mashhad/")) {
        await expect(page.locator('main a[href*="/mashhad/stations/"]')).toHaveCount(0);
      } else {
        await expect(page.locator('main ol a[href*="/stations/"]').first()).toBeAttached();
      }
    }
    expect((await request.get("/tehran/lines/999")).status()).toBe(404);
  } finally { await context.close(); }
});

test("line 5 guide preserves English navigation to the existing station detail", async ({ page }) => {
  await page.goto("/tehran/lines/5?lang=en");
  await expect(page.getByRole("heading", { name: "Tehran Metro Line 5" })).toBeVisible();
  await expect(page).toHaveTitle("Tehran Metro Line 5 | Route & Stations | metto");
  await page.locator('main ol a[href="/tehran/stations/karaj?lang=en"]').first().click();
  await expect(page.getByRole("heading", { name: "Karaj Metro Station" })).toBeVisible();
});

test("line hub avoids duplicate navigation and adapts to mobile and desktop", async ({ page }) => {
  for (const viewport of [{ width: 320, height: 720 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/tehran/lines/5?lang=en");
    await expect(page.getByTestId("line-hub-header")).toBeVisible();
    await expect(page.getByTestId("line-hub-actions")).toHaveCount(0);
    await expect(page.getByTestId("line-station-timeline")).toHaveCount(1);
    await expect(page.locator("#line-map")).toHaveCount(0);
    await expect(page.getByTestId("line-hub-header").locator("svg")).toHaveCount(0);
    await expect(page.getByLabel("Select station")).toBeVisible();
    const timeline = await page.getByTestId("line-station-timeline").boundingBox();
    const service = await page.getByTestId("line-hub-service").boundingBox();
    expect(timeline).not.toBeNull();
    expect(service).not.toBeNull();
    if (viewport.width >= 1024) {
      expect(service!.x).toBeGreaterThan(timeline!.x + timeline!.width - 1);
      expect(Math.abs(service!.y - timeline!.y)).toBeLessThan(10);
      expect(timeline!.width + service!.width).toBeGreaterThan(700);
    } else {
      expect(timeline!.y).toBeGreaterThan(service!.y);
      expect(Math.abs(service!.width - timeline!.width)).toBeLessThan(3);
    }
    expect(await page.getByTestId("line-hub").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.getByLabel("Select station").selectOption("tehran:station:karaj");
  await expect(page.getByRole("link", { name: "View station timetable" })).toHaveAttribute("href", "/tehran/stations/karaj?lang=en#station-timetable");
  await page.getByRole("link", { name: "View station timetable" }).click();
  await expect(page).toHaveURL(/\/tehran\/stations\/karaj\?lang=en#station-timetable$/);
  await expect(page.locator("#station-timetable")).toBeVisible();
});

test("line hub desktop layout mirrors in Persian", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/tehran/lines/5?lang=fa");
  const hub = page.getByTestId("line-hub");
  await expect(hub).toHaveAttribute("dir", "rtl");
  const timeline = await page.getByTestId("line-station-timeline").boundingBox();
  const service = await page.getByTestId("line-hub-service").boundingBox();
  expect(timeline!.x).toBeGreaterThan(service!.x + service!.width - 1);
});

test("untimed line hub never advertises timetable actions", async ({ page, request }) => {
  const response = await request.get("/mashhad/lines/1");
  test.skip(response.status() === 404, "Mashhad is not enabled in this deployment");
  await page.goto("/mashhad/lines/1?lang=en");
  await expect(page.getByTestId("line-hub-actions")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Train times" })).toHaveCount(0);
  await expect(page.locator("#line-timetable")).toHaveCount(0);
  await expect(page.getByText("Train timetables are not available in Metto for this city yet.")).toBeVisible();
});
