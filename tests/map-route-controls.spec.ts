import { expect, test, type Page } from "@playwright/test";
import { STATION_MAP } from "../lib/route";
import { unavailableWalkingApi } from "./helpers/walking";

// Map route controls: clear-route button + arbitrary point picking.
// Persian UI by default (no stored lang). Nominatim is always intercepted —
// never depend on live geocoding.

const FROM = "tajrish";
const TO = "tehran-sadeghiyeh";

function routeUrl() {
  return (
    `/map?from=${FROM}&to=${TO}` +
    `&op=35.8022,51.4350,${encodeURIComponent("مبدأ تست")}` +
    `&dp=35.7000,51.4000,${encodeURIComponent("مقصد تست")}`
  );
}

async function mapReady(page: Page) {
  await expect(page.locator('[aria-label="Metro on real map"]')).toBeVisible({
    timeout: 30_000,
  });
}

/** Suppress the one-time save notice so it never covers click targets. */
async function suppressSaveNotice(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("metto.mapSaveNoticeSeen", "1");
    } catch {
      // Storage unavailable — notice may show; tests avoid the top stack.
    }
  });
}

function endpointStrokes(page: Page) {
  return page.locator('.leaflet-overlay-pane path[stroke="#cc0e2d"]');
}

/** Click somewhere on the map that is (probably) not a marker. Retries a
 *  few spots; closes a station detail if a dot was hit instead. */
async function clickEmptyMap(page: Page) {
  const mapBox = await page
    .locator('[aria-label="Metro on real map"]')
    .boundingBox();
  expect(mapBox).toBeTruthy();
  const box = mapBox!;
  const candidates = [
    { x: box.x + box.width * 0.85, y: box.y + box.height * 0.25 },
    { x: box.x + box.width * 0.15, y: box.y + box.height * 0.75 },
    { x: box.x + box.width * 0.5, y: box.y + box.height * 0.88 },
  ];
  const pick = page.getByTestId("map-pick-card");
  for (const pt of candidates) {
    await page.mouse.click(pt.x, pt.y);
    try {
      await expect(pick).toBeVisible({ timeout: 2_000 });
      return;
    } catch {
      // Either a station detail opened (dot/label hit) or nothing yet.
    }
    const stationCard = page.getByTestId("map-station-card");
    if (await stationCard.isVisible()) {
      await stationCard.getByRole("button", { name: "بستن" }).click();
    }
  }
  await expect(pick).toBeVisible({ timeout: 5_000 });
}

test.describe("map route controls", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-09-07T10:00:00+03:30"));
    await unavailableWalkingApi(page);
  });
  test("clear removes route, pins, params — planner storage survives", async ({
    page,
  }) => {
    // NOTE: addInitScript serializes the function into the page — it must
    // not close over module variables (they arrive undefined in the
    // browser and the try/catch would silently skip the seed). Inline
    // every literal instead.
    await page.addInitScript(() => {
      try {
        localStorage.setItem("metto.mapSaveNoticeSeen", "1");
        localStorage.setItem("route.from", "tajrish");
        localStorage.setItem("route.to", "tehran-sadeghiyeh");
        localStorage.setItem(
          "route.originPlace",
          JSON.stringify({ lat: 35.8022, lng: 51.435, label: "مبدأ تست" }),
        );
      } catch {
        // Storage unavailable — persistence asserts below are skipped.
      }
    });
    await page.goto(routeUrl(), { waitUntil: "domcontentloaded" });
    await mapReady(page);

    // Seeded route renders: endpoint dots + both place cards + clear button.
    await expect(endpointStrokes(page)).not.toHaveCount(0, {
      timeout: 15_000,
    });
    await expect(page.getByTestId("map-place-card")).toHaveCount(2, {
      timeout: 15_000,
    });
    const clearBtn = page.getByTestId("map-clear-route");
    await expect(clearBtn).toBeVisible();
    await expect(clearBtn).toHaveAttribute("aria-label", "پاک کردن مسیر");

    await clearBtn.click();

    // Overlay, cards and params are gone…
    await expect(endpointStrokes(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId("map-place-card")).toHaveCount(0);
    await expect(page.getByTestId("map-pick-card")).toHaveCount(0);
    await expect(clearBtn).toHaveCount(0);
    const params = new URL(page.url()).searchParams;
    for (const k of [
      "from",
      "to",
      "op",
      "dp",
      "oPlat",
      "oPlng",
      "oPlabel",
      "dPlat",
      "dPlng",
      "dPlabel",
      "station",
    ]) {
      expect(params.has(k)).toBe(false);
    }
    // …but planner persistence is untouched.
    expect(await page.evaluate(() => localStorage.getItem("route.from"))).toBe(
      FROM,
    );
    expect(await page.evaluate(() => localStorage.getItem("route.to"))).toBe(
      TO,
    );
    expect(
      await page.evaluate(() => localStorage.getItem("route.originPlace")),
    ).toContain("مبدأ تست");
  });

  test("clear control hides when there is nothing to clear", async ({
    page,
  }) => {
    await suppressSaveNotice(page);
    await page.goto("/map", { waitUntil: "domcontentloaded" });
    await mapReady(page);
    await expect(page.getByTestId("map-clear-route")).toHaveCount(0);
  });

  test("pick point → set as origin writes from + exact op pin", async ({
    page,
  }) => {
    await suppressSaveNotice(page);
    // Nominatim fails → a readable localized fallback, never raw coordinates.
    await page.route("**://nominatim.openstreetmap.org/**", (route) =>
      route.abort("blockedbyclient"),
    );
    await page.goto("/map", { waitUntil: "domcontentloaded" });
    await mapReady(page);

    await clickEmptyMap(page);
    const pick = page.getByTestId("map-pick-card");
    await expect(pick).toContainText("انتخاب این نقطه");
    await expect(pick).toContainText("نزدیک‌ترین ایستگاه");
    await expect(pick.locator("h3")).toHaveText("نقطه انتخاب‌شده روی نقشه");

    await pick.getByRole("button", { name: "تنظیم به‌عنوان مبدأ" }).click();
    // router.replace commits asynchronously; poll for the params instead
    // of reading page.url() in the same tick as the click.
    await expect(page).toHaveURL(/[?&]from=/);

    const url = new URL(page.url());
    expect(url.pathname).toBe("/map");
    expect(url.searchParams.get("from")).toBeTruthy();
    const op = url.searchParams.get("op");
    expect(op).toBeTruthy();
    const [opLat, opLng] = op!.split(",").slice(0, 2).map(Number);
    // Coordinates still survive in the shareable URL for accurate routing,
    // but they are not used as the visible name.
    expect(op!.split(",")[0]).toMatch(/^\d{2}\.\d{4}$/);
    expect(op!.split(",")[1]).toMatch(/^\d{2}\.\d{4}$/);
    expect(opLat).toBeGreaterThan(35);
    expect(opLng).toBeGreaterThan(51);
    expect(op!).toContain("نقطه انتخاب‌شده روی نقشه");
    await expect(pick).toHaveCount(0);
    // Origin pin card renders for the new endpoint.
    await expect(page.getByTestId("map-place-card")).toHaveCount(1, {
      timeout: 15_000,
    });
    await expect(page.getByTestId("map-place-card")).toContainText("نقطه انتخاب‌شده روی نقشه");
    await expect(page.getByTestId("map-place-card")).not.toContainText(/\d{2}\.\d{4}/);
    await page.goto(`/route?from=${url.searchParams.get("from")}&op=${encodeURIComponent(op!)}`);
    await expect(page.getByText("نقطه انتخاب‌شده روی نقشه", { exact: true })).toBeVisible();
  });

  test("pick point → set as destination redraws route, stays on /map", async ({
    page,
  }) => {
    await suppressSaveNotice(page);
    await page.route("**://nominatim.openstreetmap.org/**", (route) =>
      route.abort("blockedbyclient"),
    );
    await page.goto(`/map?from=${FROM}`, { waitUntil: "domcontentloaded" });
    await mapReady(page);

    await clickEmptyMap(page);
    const pick = page.getByTestId("map-pick-card");
    // Origin already present → destination is the emphasized primary.
    await pick.getByRole("button", { name: "تنظیم به‌عنوان مقصد" }).click();
    await expect(page).toHaveURL(/[?&]to=/);

    const url = new URL(page.url());
    expect(url.pathname).toBe("/map");
    expect(url.searchParams.get("from")).toBe(FROM);
    expect(url.searchParams.get("to")).toBeTruthy();
    expect(url.searchParams.get("dp")).toBeTruthy();
    await expect(pick).toHaveCount(0);
    // Both endpoints set → route overlay redraws in place.
    await expect(endpointStrokes(page)).not.toHaveCount(0, {
      timeout: 15_000,
    });
  });

  test("older coordinate-labelled links render readable labels on both pages", async ({ page }) => {
    await suppressSaveNotice(page);
    const op = encodeURIComponent("35.6316,51.2794,35.6316, 51.2794");
    await page.goto(`/map?from=chitgar&op=${op}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("map-place-card")).toContainText("نقطه انتخاب‌شده روی نقشه");
    await expect(page.getByTestId("map-place-card")).not.toContainText("35.6316");
    await page.goto(`/route?from=chitgar&op=${op}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("نقطه انتخاب‌شده روی نقشه", { exact: true })).toBeVisible();
    await expect(page.getByText("35.6316", { exact: false })).toHaveCount(0);
  });

  test("resolved reverse-geocode label shows in the pick card", async ({
    page,
  }) => {
    await suppressSaveNotice(page);
    await page.route("**://nominatim.openstreetmap.org/**", (route) => {
      if (route.request().url().includes("/reverse?")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            address: { neighbourhood: "نارمک" },
          }),
        });
      }
      return route.abort("blockedbyclient");
    });
    await page.goto("/map", { waitUntil: "domcontentloaded" });
    await mapReady(page);

    await clickEmptyMap(page);
    const pick = page.getByTestId("map-pick-card");
    await expect(pick.locator("h3")).toContainText("نارمک", {
      timeout: 15_000,
    });
    // The pick card stays neutral: nearest-station context, never a
    // too-far warning (that decision belongs to routing, not picking).
    await expect(pick.getByText("برای پیاده‌روی دور است")).toHaveCount(0);
  });

  test("station dot click opens detail, never a pick card", async ({
    page,
  }) => {
    await suppressSaveNotice(page);
    await page.goto(`/map?from=${FROM}&to=${TO}`, {
      waitUntil: "domcontentloaded",
    });
    await mapReady(page);
    const dots = page.locator(".metro-station-dot");
    await expect(dots.first()).toBeAttached({ timeout: 15_000 });
    // First in DOM order may be clipped outside the Leaflet viewport.
    // Pick a visible, unobstructed dot instead of forcing an offscreen click.
    const viewport = await page.locator('[aria-label="Metro on real map"]').boundingBox();
    expect(viewport).toBeTruthy();
    const findDot = () => dots.evaluateAll((nodes, box) => {
      let bestIndex = -1;
      let bestDistance = Infinity;
      nodes.forEach((node, i) => {
        const b = node.getBoundingClientRect();
        const x = b.left + b.width / 2;
        const y = b.top + b.height / 2;
        if (x < box.x + 40 || x > box.x + box.width - 40 ||
            y < box.y + 60 || y > box.y + box.height - 60) return;
        const target = document.elementFromPoint(x, y);
        if (target !== node && !node.contains(target)) return;
        const distance = Math.hypot(x - (box.x + box.width / 2), y - (box.y + box.height / 2));
        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = i;
        }
      });
      return bestIndex;
    }, viewport!);
    // The first marker can attach before Leaflet finishes fitting the route.
    let index = -1;
    await expect.poll(async () => {
      index = await findDot();
      return index;
    }).toBeGreaterThanOrEqual(0);
    expect(index).toBeGreaterThanOrEqual(0);
    await dots.nth(index).click();

    await expect(page.getByTestId("map-station-card")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("map-pick-card")).toHaveCount(0);
  });

  test("map control clicks and drags never pick", async ({ page }) => {
    await suppressSaveNotice(page);
    await page.goto("/map", { waitUntil: "domcontentloaded" });
    await mapReady(page);
    const pick = page.getByTestId("map-pick-card");

    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.waitForTimeout(1_000);
    await expect(pick).toHaveCount(0);

    const mapBox = await page
      .locator('[aria-label="Metro on real map"]')
      .boundingBox();
    expect(mapBox).toBeTruthy();
    const cx = mapBox!.x + mapBox!.width / 2;
    const cy = mapBox!.y + mapBox!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 220, cy + 120, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(1_500);
    await expect(pick).toHaveCount(0);
  });

  test("same-station pins do not fabricate a direct walk line when directions fail", async ({
    page,
  }) => {
    await suppressSaveNotice(page);
    await page.goto(
      `/map?from=chitgar&to=chitgar&op=35.7265,51.2427,${encodeURIComponent("کوهک")}&dp=35.7265,51.2426,${encodeURIComponent("کوهک")}`,
      { waitUntil: "domcontentloaded" },
    );
    await mapReady(page);
    const overlay = ".leaflet-overlay-pane";
    // No invented pin-to-pin line when the pedestrian API is unavailable.
    await expect(
      page.locator(`${overlay} path[stroke="#a3a3a3"]`),
    ).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId("map-walking-unavailable")).toContainText("مسیر پیاده‌روی پیدا نشد");
    // …instead of the green/red pin-to-station stubs.
    await expect(
      page.locator(`${overlay} path[stroke="#22c55e"]`),
    ).toHaveCount(0);
    await expect(
      page.locator(`${overlay} path[stroke="#ef4444"]`),
    ).toHaveCount(0);
  });

  test("close pins on different stations do not promote an unverified walk", async ({
    page,
  }) => {
    // A short straight line might beat the metro, but the street API is
    // unavailable here: do not present walking as a verified alternative.
    await suppressSaveNotice(page);
    await page.goto(
      `/map?from=shahid-ashrafi-esfahani&to=tehran-sadeghiyeh&op=35.7275,51.3346,${encodeURIComponent("مرزداران")}&dp=35.7261,51.3345,${encodeURIComponent("اباذر")}`,
      { waitUntil: "domcontentloaded" },
    );
    await mapReady(page);
    const overlay = ".leaflet-overlay-pane";
    await expect(page.getByTestId("map-place-card")).toHaveCount(2);
    await expect(page.getByTestId("walk-suggest")).toHaveCount(0);
    await expect(page.locator(`${overlay} path[stroke="#a3a3a3"]`)).toHaveCount(0);
    // Both pin-to-station attempts failed: keep endpoint markers and the
    // metro path, but never invent straight walking lines.
    await expect(page.locator(`${overlay} path[stroke="#22c55e"]`)).toHaveCount(0);
    await expect(page.locator(`${overlay} path[stroke="#ef4444"]`)).toHaveCount(0);
    await expect(page.getByTestId("map-walking-unavailable")).toHaveCount(2);
  });

  test("unverified walking never displaces the metro itinerary", async ({ page }) => {
    await suppressSaveNotice(page);
    await page.goto(
      `/map?from=shohada-ye-hefdah-e-shahrivar&to=meydan-e-khorasan&op=35.6689,51.4458,${encodeURIComponent("قیام")}&dp=35.6642,51.4465,${encodeURIComponent("طیب")}`,
      { waitUntil: "domcontentloaded" },
    );
    await mapReady(page);
    await expect(page.getByTestId("walk-suggest")).toHaveCount(0);
    await expect(page.getByTestId("map-route-mode-toggle")).toHaveCount(0);
    await expect(page.locator(".leaflet-overlay-pane path[stroke='#a3a3a3']")).toHaveCount(0);
    await expect(page.locator(".leaflet-overlay-pane path[stroke-width='6']")).not.toHaveCount(0);
  });

  test("far pins keep metro endpoints without inventing station walking stubs", async ({
    page,
  }) => {
    await suppressSaveNotice(page);
    // Keep both pins near their stations: the shared control URL's old
    // destination was 6.5 km from its station, making the full metro trip lose.
    const dest = STATION_MAP.get(TO)!.location;
    await page.goto(`/map?from=${FROM}&to=${TO}&op=35.8022,51.4350,Origin&dp=${dest.lat + 0.001},${dest.lng},Destination`, { waitUntil: "domcontentloaded" });
    await mapReady(page);
    const overlay = ".leaflet-overlay-pane";
    await expect(page.getByTestId("map-place-card")).toHaveCount(2, {
      timeout: 15_000,
    });
    await expect(
      page.locator(`${overlay} path[stroke="#a3a3a3"]`),
    ).toHaveCount(0);
    // No green/red station approach is a street route until verified.
    await expect(
      page.locator(`${overlay} path[stroke="#22c55e"]`),
    ).toHaveCount(0, { timeout: 15_000 });
    await expect(
      page.locator(`${overlay} path[stroke="#ef4444"]`),
    ).toHaveCount(0, { timeout: 15_000 });
  });

  test("long unverified walks keep metro and warn about other transport", async ({ page }) => {
    await suppressSaveNotice(page);
    await page.goto(routeUrl(), { waitUntil: "domcontentloaded" });
    await mapReady(page);
    // Long walks near the start or end are not evidence that walking the
    // full journey wins. Show an access warning and retain the metro.
    await expect(page.getByTestId("walk-suggest")).toHaveCount(0);
    await expect(page.getByTestId("map-place-card").last()).toContainText("شاید وسیلهٔ دیگری مناسب‌تر باشد");
    await expect(page.locator("path.metto-walking-approximation[stroke='#a3a3a3']")).toHaveCount(0);
  });

  test("close pins show no unverified station walking approaches", async ({
    page,
  }) => {
    // A plausible short walk must not be promoted from the
    // origin/destination straight-line proximity alone.
    await suppressSaveNotice(page);
    await page.goto(
      `/map?from=eram-e-sabz&to=varzeshgah-e-azadi&op=35.7222,51.2934,${encodeURIComponent("ارم")}&dp=35.7202,51.2872,${encodeURIComponent("ورزشگاه آزادی")}`,
      { waitUntil: "domcontentloaded" },
    );
    await mapReady(page);
    const overlay = ".leaflet-overlay-pane";
    await expect(page.locator(`${overlay} path[stroke="#a3a3a3"]`)).toHaveCount(0);
    await expect(page.getByTestId("walk-suggest")).toHaveCount(0);
    await expect(page.locator(`${overlay} path[stroke="#22c55e"]`)).toHaveCount(0);
    await expect(page.locator(`${overlay} path[stroke="#ef4444"]`)).toHaveCount(0);
  });

  test("haram/kahrizak control: far pins, no toast, metro stays", async ({
    page,
  }) => {
    // Pins ~5.6 km apart with a short adjacent ride: keep the metro
    // journey but do not invent disconnected pedestrian stubs.
    await suppressSaveNotice(page);
    await page.goto(
      `/map?from=haram-e-hazrat-e-abdol-azim&to=kahrizak&op=35.4757,51.5577,${encodeURIComponent("35.4757, 51.5577")}&dp=35.4251,51.5558,${encodeURIComponent("35.4251, 51.5558")}`,
      { waitUntil: "domcontentloaded" },
    );
    await mapReady(page);
    const overlay = ".leaflet-overlay-pane";
    await expect(page.getByTestId("map-place-card")).toHaveCount(2, {
      timeout: 15_000,
    });
    await expect(page.getByTestId("walk-suggest")).toHaveCount(0);
    await expect(
      page.locator(`${overlay} path[stroke="#a3a3a3"]`),
    ).toHaveCount(0);
    await expect(
      page.locator(`${overlay} path[stroke="#22c55e"]`),
    ).toHaveCount(0, { timeout: 15_000 });
    await expect(
      page.locator(`${overlay} path[stroke="#ef4444"]`),
    ).toHaveCount(0, { timeout: 15_000 });
    await expect(endpointStrokes(page)).not.toHaveCount(0, {
      timeout: 15_000,
    });
  });
});
