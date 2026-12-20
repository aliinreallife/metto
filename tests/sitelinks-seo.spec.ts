import { expect, test } from "@playwright/test";

// Google's sitelinks are automatically chosen. These assertions protect the
// site signals Google can use: a unique page H1, a meaningful page title,
// and real internal links with descriptive, visible anchor text.
test.describe("descriptive site links", () => {
  const mapTitle = "نقشه مترو تهران | خطوط و ایستگاه‌های تقاطعی | متو";
  const mapAliasTitle = "نقشه مترو تهران آنلاین | خطوط و ایستگاه‌ها | متو";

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

  test("only /map has the new Tehran map title in server-rendered metadata", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      const description = "نقشه مترو تهران را بزرگ کن تا خطوط و ایستگاه‌های تقاطعی را ببینی. برای دیدن امکانات و جزئیات هر ایستگاه، آن را روی نقشه انتخاب کن.";
      for (const { path, title, heading } of [
        { path: "/map", title: mapTitle, heading: "نقشه مترو تهران" },
        { path: "/tehran/map", title: mapAliasTitle, heading: "نقشه مترو تهران آنلاین" },
      ]) {
        const response = await page.goto(path, { waitUntil: "domcontentloaded" });
        expect(response?.status()).toBe(200);
        await expect(page).toHaveTitle(title);
        await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", title);
        await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute("content", title);
        await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", description);
        const canonical = page.locator('link[rel="canonical"]');
        await expect(canonical).toHaveCount(1);
        await expect(canonical).toHaveAttribute("href", "https://metto.ir/map");
        const mainHeading = page.getByRole("heading", { level: 1, includeHidden: true });
        await expect(mainHeading).toHaveCount(1);
        await expect(mainHeading).toHaveText(heading);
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
    await expect(page.getByTestId("map-route-state")).toBeVisible();
    await expect(page).toHaveTitle(mapTitle);
    await expect(page.locator("header h1")).toHaveCount(0);

    const language = page.getByRole("button", { name: /تغییر زبان|Toggle language/ });
    await language.click();
    await expect(page).toHaveTitle("Tehran Metro Map | Lines & Stations | metto");
    await language.click();
    await expect(page).toHaveTitle(mapTitle);

    await page.goto("/tehran/map", { waitUntil: "load" });
    await expect(page.getByTestId("map-route-state")).toBeVisible();
    await expect(page).toHaveTitle(mapAliasTitle);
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

test("line hub has a colored header and a single responsive station timeline", async ({ page }) => {
  for (const viewport of [{ width: 320, height: 720 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/tehran/lines/5?lang=en");
    const hub = page.getByTestId("line-hub");
    await expect(hub).toHaveAttribute("dir", "ltr");
    const header = page.getByTestId("line-hub-header");
    await expect(header).toBeVisible();
    expect(await header.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    await expect(page.getByTestId("line-hub-actions")).toHaveCount(0);
    await expect(page.getByTestId("line-hub-service")).toHaveCount(0);
    await expect(page.getByTestId("line-station-timeline")).toHaveCount(1);
    await expect(page.locator("#line-map, #line-timetable")).toHaveCount(0);
    await expect(header.locator("svg")).toHaveCount(0);
    const timeline = await page.getByTestId("line-station-timeline").boundingBox();
    const top = await header.boundingBox();
    expect(timeline).not.toBeNull();
    expect(top).not.toBeNull();
    expect(timeline!.y).toBeGreaterThan(top!.y + top!.height - 1);
    expect(Math.abs(timeline!.width - top!.width)).toBeLessThan(3);
    if (viewport.width >= 1024) expect(timeline!.width).toBeGreaterThan(700);
    expect(await hub.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.locator('main ol a[href="/tehran/stations/karaj?lang=en"]').first().click();
  await expect(page.locator("#station-timetable")).toBeVisible();
});

test("line hub preserves Persian RTL and station links on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/tehran/lines/5?lang=fa");
  const hub = page.getByTestId("line-hub");
  await expect(hub).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("خط ۵ مترو تهران");
  await expect(page.locator('main ol a[href="/tehran/stations/karaj"]').first()).toBeAttached();
  await expect(page.locator("#line-timetable")).toHaveCount(0);
});

test("untimed line hub never advertises timetable actions", async ({ page, request }) => {
  const response = await request.get("/mashhad/lines/1");
  test.skip(response.status() === 404, "Mashhad is not enabled in this deployment");
  await page.goto("/mashhad/lines/1?lang=en");
  await expect(page.getByTestId("line-hub-actions")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Train times" })).toHaveCount(0);
  await expect(page.locator("#line-timetable")).toHaveCount(0);
  await expect(page.getByTestId("line-station-timeline")).toBeVisible();
  await expect(page.getByTestId("line-hub-service")).toHaveCount(0);
});

test("network explorer links every published city line without JavaScript", async ({ browser, request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  const paths = [...xml.matchAll(/<loc>https:\/\/metto\.ir(\/[^/]+\/lines\/\d+)<\/loc>/g)].map(match => match[1]);
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    for (const city of [...new Set(paths.map(path => path.split("/")[1]))]) {
      await page.goto(city === "tehran" ? "/stations" : `/${city}/stations`);
      const grid = page.getByTestId("network-line-grid");
      const expected = paths.filter(path => path.startsWith(`/${city}/`));
      await expect(grid.getByTestId("network-line-card")).toHaveCount(expected.length);
      for (const path of expected) await expect(grid.locator(`a[href="${path}"]`)).toBeAttached();
    }
  } finally { await context.close(); }
});

test("network explorer preserves station search and adapts to mobile and desktop", async ({ page }) => {
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/stations?lang=en");
    const cards = page.getByTestId("network-line-card");
    await expect(cards).toHaveCount(7);
    const first = await cards.nth(0).boundingBox();
    const second = await cards.nth(1).boundingBox();
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(Math.abs(first!.y - second!.y)).toBeLessThan(2);
    if (width === 1440) {
      const fourth = await cards.nth(3).boundingBox();
      expect(Math.abs(first!.y - fourth!.y)).toBeLessThan(2);
    }
    expect(await page.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  const search = page.getByLabel(/Search stations/);
  await search.fill("Karaj");
  await expect(page.getByTestId("network-line-grid")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Station details: Karaj", exact: true })).toBeVisible();
  await search.fill("");
  const card = page.getByTestId("network-line-grid").locator('a[href="/tehran/lines/5?lang=en"]');
  await expect(card).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/tehran\/lines\/5\?lang=en$/);
  await expect(page.getByRole("heading", { name: "Tehran Metro Line 5" })).toBeVisible();
});

test("desktop directory aligns station card bottoms and action bars despite different content", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/stations?lang=en");
  const cards = page.getByTestId("station-card");
  await expect(cards.first()).toBeVisible();
  // The grid contains operational, interchange, and unfinished stations.
  // Wait for real station timetable loading to settle before measuring.
  await expect(page.getByText("Loading schedule...", { exact: true })).toHaveCount(0);
  const boxes = await cards.evaluateAll(elements => elements.map(element => {
    const card = element.getBoundingClientRect();
    const actions = element.querySelector('[data-testid="station-card-actions"]')!.getBoundingClientRect();
    return { top: card.top, bottom: card.bottom, actionTop: actions.top, actionBottom: actions.bottom };
  }));
  expect(boxes.length).toBeGreaterThan(10);
  let pairs = 0;
  for (let i = 0; i + 1 < boxes.length; i += 2) {
    const a = boxes[i], b = boxes[i + 1];
    expect(Math.abs(a.top - b.top)).toBeLessThan(2);
    expect(Math.abs(a.bottom - b.bottom)).toBeLessThan(2);
    expect(Math.abs(a.actionTop - b.actionTop)).toBeLessThan(2);
    expect(Math.abs(a.actionBottom - b.actionBottom)).toBeLessThan(2);
    pairs++;
  }
  expect(pairs).toBeGreaterThan(5);
  await page.setViewportSize({ width: 390, height: 844 });
  const first = cards.first();
  await expect(first).toBeVisible();
  expect(await first.evaluate(el => getComputedStyle(el).height)).not.toBe("0px");
  expect(await first.getByTestId("station-card-spacer").evaluate(el => getComputedStyle(el).display)).toBe("none");
});

test("line 5 explorer identifies Golshahr service rather than the physical extension", async ({ page }) => {
  await page.goto("/stations?lang=en");
  const card = page.getByTestId("network-line-grid").locator('a[href="/tehran/lines/5?lang=en"]');
  await expect(card).toContainText("Golshahr");
  await expect(card).not.toContainText("Hashtgerd extension from Golshahr");
  await expect(card).not.toContainText("Qasem Soleimani");
  await page.getByLabel(/Search stations/).fill("Karaj");
  const station = page.getByTestId("station-card").filter({ has: page.getByRole("link", { name: "Station details: Karaj", exact: true }) });
  await expect(station.getByRole("button", { name: "Timetable", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Station details: Karaj", exact: true }).click();
  await expect(page.locator("#station-timetable")).toBeVisible();
});


test("directory keeps usable timetables and omits unsupported ones", async ({ page, request }) => {
  await page.goto("/stations?lang=en");
  const search = page.getByLabel(/Search stations/);
  await search.fill("Vavan");
  await expect(page.getByTestId("station-card").first()).toBeVisible();
  await expect(page.getByTestId("station-card-actions").getByRole("button", { name: "Timetable", exact: true })).toHaveCount(0);
  await search.fill("Azadegan");
  await page.getByTestId("station-card-actions").getByRole("button", { name: "Timetable", exact: true }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  for (const city of ["isfahan", "tabriz", "mashhad"]) {
    if ((await request.get(`/${city}/stations`)).status() !== 200) continue;
    await page.goto(`/${city}/stations?lang=en`);
    const actions = page.getByTestId("station-card-actions").getByRole("button", { name: "Timetable", exact: true });
    if (city === "mashhad") await expect(actions).toHaveCount(0);
    else await expect(actions.first()).toBeVisible();
  }
});

test("station directory renders progressively but searches the full catalog", async ({ page, request }) => {
  const html = await (await request.get("/stations")).text();
  // The old full-directory response was 841789 decoded bytes in the supplied
  // Lighthouse capture. Guard against regrowing the full card DOM in HTML.
  expect(new TextEncoder().encode(html).length).toBeLessThan(450_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/stations?lang=en");
  const cards = page.getByTestId("station-card");
  await expect(cards).toHaveCount(24);
  await cards.last().scrollIntoViewIfNeeded();
  await expect.poll(() => cards.count()).toBeGreaterThan(24);
  await page.getByLabel(/Search stations/).fill("Tajrish");
  await expect(page.getByRole("link", { name: "Station details: Tajrish" })).toBeVisible();
});


test("all published metro line cards survive a cold offline restart", async ({ page, context, request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  const paths = [...xml.matchAll(/<loc>https:\/\/metto\.ir(\/[^/]+\/lines\/\d+)<\/loc>/g)].map(match => match[1]);
  expect(paths.length).toBeGreaterThanOrEqual(11);
  await page.goto("/route?lang=en");
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 120_000 });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Visit one line guide online to verify visited line guides open offline;
  // leave all other line guides unvisited so they use the in-page offline
  // line filter without bulk precaching.
  await page.goto("/tehran/lines/1?lang=en");
  await expect(page.getByTestId("line-station-timeline")).toBeVisible();
  await context.setOffline(true);
  await page.close();
  const offlinePage = await context.newPage();
  await offlinePage.setViewportSize({ width: 390, height: 844 });
  try {
    for (const city of [...new Set(paths.map(path => path.split("/")[1]))]) {
      const directory = city === "tehran" ? "/stations" : `/${city}/stations`;
      const expected = paths.filter(path => path.startsWith(`/${city}/`));
      for (const lang of ["fa", "en"]) {
        const response = await offlinePage.goto(directory + "?lang=" + lang);
        expect(response?.fromServiceWorker()).toBe(true);
        const grid = offlinePage.locator("#main-content").getByTestId("network-line-grid");
        await expect(grid).toBeVisible();
        await expect(grid.getByTestId("network-line-card")).toHaveCount(expected.length);
        for (const path of expected) {
          await expect(grid.locator(`a[href="${path}${lang === "en" ? "?lang=en" : ""}"]`)).toBeVisible();
        }
        const first = grid.getByTestId("network-line-card").first();
        const href = (await first.getAttribute("href"))!;
        const targetPath = href.split("?")[0];
        await first.click();
        if (targetPath === "/tehran/lines/1") {
          // Visited guide opens directly from the build-scoped guide cache.
          await expect.poll(() => new URL(offlinePage.url()).pathname).toBe(targetPath);
          await expect(offlinePage.getByTestId("line-station-timeline")).toBeVisible();
          await offlinePage.goBack();
          await expect(grid.getByTestId("network-line-card")).toHaveCount(expected.length);
        } else {
          // Unvisited line card filters the offline stations directory in-place.
          expect(new URL(offlinePage.url()).pathname).toBe(directory);
          await expect(offlinePage.getByRole("button", { name: lang === "fa" ? /^خط / : /^Line / }).first()).toHaveAttribute("aria-pressed", "true");
        }
      }
    }
    // Also cover the legacy Tehran city alias, not only the canonical path.
    await offlinePage.goto("/tehran/stations?lang=en");
    await expect(offlinePage.getByTestId("network-line-card")).toHaveCount(7);
  } finally {
    await offlinePage.close();
    await context.setOffline(false);
  }
});

test("station cards keep Details aligned at the inline-end edge across badges", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const { lang, query, edge } of [
    { lang: "fa", query: "آیت‌الله", edge: "left" as const },
    { lang: "en", query: "Ayatollah", edge: "right" as const },
  ]) {
    await page.goto(`/stations?lang=${lang}`);
    await page.getByLabel(lang === "fa" ? /جستجوی ایستگاه/ : /Search stations/).fill(query);
    const details = page.getByTestId("station-card-details");
    await expect(details).toHaveCount(2);
    const rects = await details.evaluateAll(nodes =>
      nodes.map(node => {
        const card = node.closest('[data-testid="station-card"]')!.getBoundingClientRect();
        const box = node.getBoundingClientRect();
        return {
          leftInset: box.left - card.left,
          rightInset: card.right - box.right,
        };
      }),
    );
    const key = edge === "left" ? "leftInset" : "rightInset";
    expect(Math.abs(rects[0][key] - rects[1][key])).toBeLessThan(2);
  }
});

test("mobile route view scrolls both action buttons clear of the fixed footer (including TWA inset)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/route?from=tajrish&to=azadegan&lang=fa&twa=android");
  const actions = page.getByTestId("route-actions");
  await expect(actions).toBeVisible({ timeout: 20_000 });
  const footer = page.locator("footer.fixed.bottom-0");
  await expect(footer).toBeVisible();

  const assertButtonsClearOfFooter = async () => {
    const result = await page.evaluate(() => {
      const actionsEl = document.querySelector('[data-testid="route-actions"]') as HTMLElement | null;
      const footerEl = document.querySelector("footer.fixed.bottom-0") as HTMLElement | null;
      const scroller = actionsEl?.closest(".overflow-y-auto") as HTMLElement | null;
      if (!actionsEl || !footerEl || !scroller) return null;
      scroller.scrollTop = scroller.scrollHeight;
      const footerRect = footerEl.getBoundingClientRect();
      const buttons = [...actionsEl.querySelectorAll("a, button")].map(el => {
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return {
          bottom: rect.bottom,
          top: rect.top,
          hitSelf: !!hit && (hit === el || el.contains(hit)),
        };
      });
      return { footerTop: footerRect.top, buttons };
    });
    expect(result).not.toBeNull();
    expect(result!.buttons).toHaveLength(2);
    for (const button of result!.buttons) {
      expect(button.bottom).toBeLessThanOrEqual(result!.footerTop);
      expect(button.hitSelf).toBe(true);
    }
  };

  await assertButtonsClearOfFooter();

  // Simulate Android 15/16 edge-to-edge TWA 3-button nav bar safe-area inset (48px).
  await page.evaluate(() => {
    const nav = document.querySelector("footer.fixed.bottom-0 nav") as HTMLElement | null;
    if (nav) nav.style.paddingBottom = "48px";
  });
  await expect.poll(async () => {
    const val = await page.evaluate(() =>
      parseInt(getComputedStyle(document.documentElement).getPropertyValue("--app-bottom-inset") || "0", 10),
    );
    return val;
  }).toBeGreaterThanOrEqual(120);
  await assertButtonsClearOfFooter();
});
