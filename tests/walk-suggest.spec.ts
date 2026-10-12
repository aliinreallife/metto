import { expect, test } from "@playwright/test";

// Walk suggestion: when walking the whole way beats the metro journey, the
// planner nudges with a walk card above the (still visible) metro result.
// Persian UI by default (no stored lang).

/** Tehran YYYY-MM-DD `days` out at a fixed wall-clock time (+03:30) —
 *  deterministic far-future depart-at. */
function tehranDatePlusDays(days: number, time = "10:00:00"): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(Date.now() + days * 86_400_000);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}T${time}+03:30`;
}

test.describe("walk suggestion", () => {
  test("suggests walking when the metro ride loses (saadi → mellat, 577 m)", async ({
    page,
  }) => {
    // saadi ↔ mellat is ~577 m (~7 min walk) but routes via Imam Khomeini
    // (~17 min). A 6-day-out depart-at makes the metro wait enormous, so the
    // suggestion fires deterministically regardless of timetable.
    const at = tehranDatePlusDays(6);
    await page.goto(
      `/route?from=saadi&to=mellat&timeMode=depart&at=${encodeURIComponent(at)}`,
      { waitUntil: "domcontentloaded" },
    );
    const card = page.getByTestId("walk-suggest");
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText("پیاده‌روی سریع‌تر است");
    await expect(card).toContainText("۷ دقیقه");
    // The explanation spells out the comparison behind the nudge.
    await expect(card).toContainText("پیاده‌روی مستقیم");
    // The metro result stays below — a nudge, never a replacement.
    await expect(
      page.getByText("ایستگاه", { exact: true }).first(),
    ).toBeVisible({ timeout: 15_000 });
  });

  test("stays quiet on long journeys (tajrish → karaj)", async ({ page }) => {
    await page.goto(`/route?from=tajrish&to=karaj`, {
      waitUntil: "domcontentloaded",
    });
    // Route computes synchronously on load; give it a beat, then assert.
    await expect(
      page.getByTestId("travel-time-card"),
    ).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(3_000);
    await expect(page.getByTestId("walk-suggest")).toHaveCount(0);
  });

  test("same station with distinct close pins still suggests walking", async ({
    page,
  }) => {
    // from === to short-circuits routing, but two exact pins ~9 m apart
    // still deserve the walk comparison.
    await page.goto(
      `/route?from=chitgar&to=chitgar&op=35.7265,51.2427,${encodeURIComponent("کوهک")}&dp=35.7265,51.2426,${encodeURIComponent("کوهک")}`,
      { waitUntil: "domcontentloaded" },
    );
    const card = page.getByTestId("walk-suggest");
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText("پیاده‌روی سریع‌تر است");
    // The same-station notice stays too.
    await expect(page.getByText("مبدأ و مقصد یکسان هستند.")).toBeVisible();
  });

  test("counts station access walks: close pins, far stations", async ({
    page,
  }) => {
    // op/dp ~150 m apart but their stations are a long metro ride apart.
    // The access walks alone dwarf the direct walk; far-future depart keeps
    // the metro total huge so the card fires deterministically. (The OR
    // branches themselves are unit-proven; this exercises the plumbing.)
    const at = tehranDatePlusDays(6);
    await page.goto(
      `/route?from=shahid-ashrafi-esfahani&to=tehran-sadeghiyeh&timeMode=depart&at=${encodeURIComponent(at)}&op=35.7275,51.3346,${encodeURIComponent("مرزداران")}&dp=35.7261,51.3345,${encodeURIComponent("اباذر")}`,
      { waitUntil: "domcontentloaded" },
    );
    const card = page.getByTestId("walk-suggest");
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText("پیاده‌روی سریع‌تر است");
    await expect(card).toContainText("۲ دقیقه");
  });

  test("same station with identical points stays quiet", async ({ page }) => {
    await page.goto(`/route?from=chitgar&to=chitgar`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByTestId("travel-time-card"),
    ).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(3_000);
    await expect(page.getByTestId("walk-suggest")).toHaveCount(0);
  });

  test("no late-night service with close pins suggests walking", async ({
    page,
  }) => {
    // Last Tajrish departure is 22:00 on every timetable: 23:00 tomorrow
    // has no usable origin service, but ~600 m-apart pins stay walkable.
    const at = tehranDatePlusDays(1, "23:00:00");
    await page.goto(
      `/route?from=tajrish&to=imam-khomeini&timeMode=depart&at=${encodeURIComponent(at)}&op=35.7950,51.4370,${encodeURIComponent("نقطه الف")}&dp=35.7910,51.4330,${encodeURIComponent("نقطه ب")}`,
      { waitUntil: "domcontentloaded" },
    );
    await expect(page.getByText("در حال حاضر با مترو نمی‌رسید")).toBeVisible({
      timeout: 15_000,
    });
    const card = page.getByTestId("walk-suggest");
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText("پیاده‌روی سریع‌تر است");
  });

  test("no late-night service with far pins says walking is hard", async ({
    page,
  }) => {
    const at = tehranDatePlusDays(1, "23:00:00");
    await page.goto(
      `/route?from=tajrish&to=imam-khomeini&timeMode=depart&at=${encodeURIComponent(at)}&op=35.8100,51.4500,${encodeURIComponent("نقطه الف")}&dp=35.7800,51.4100,${encodeURIComponent("نقطه ب")}`,
      { waitUntil: "domcontentloaded" },
    );
    await expect(page.getByText("در حال حاضر با مترو نمی‌رسید")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("walk-suggest")).toHaveCount(0);
    const hard = page.getByTestId("hard-walk");
    await expect(hard).toBeVisible({ timeout: 15_000 });
    await expect(hard).toContainText("برای پیاده‌روی دور است");
    await expect(hard).toContainText("روش دیگری");
  });
});
