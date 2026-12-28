import { expect } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";

// Observe actual source starts, including the number of samples submitted
// to Web Audio. Merely creating a node is not evidence that a tone played.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      if (!this.buffer) return;
      const samples = this.buffer.getChannelData(0);
      if (!samples.some(v => Math.abs(v) > 0.1)) return;
      const data = document.documentElement.dataset;
      data.chimed = "yes";
      data.cues = [data.cues, this.buffer.duration.toFixed(2)].filter(Boolean).join(",");
    };
  });
});

test("sample alerts require the special link and a tap on desktop", async ({ page, context }) => {
  await context.grantPermissions(["notifications"]);
  await page.clock.install();
  await page.goto("/route", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("offline-status")).toBeAttached();
  await expect(page.getByTestId("demo-alerts")).toHaveCount(0);
  await page.goto("/route?rideTest=1", { waitUntil: "domcontentloaded" });
  const demo = page.getByTestId("demo-alerts");
  await expect(demo).toBeVisible();
  const status = page.getByTestId("ride-status");
  await expect(status).toHaveCount(0);
  await demo.getByRole("button", { name: "تست تعویض خط" }).click();
  await expect(status).toContainText("۱۰");
  await page.clock.fastForward(10_500);
  await expect(status).toContainText("صادقیه");
  await expect(status).toContainText("خط ۲");
  await expect(status).toContainText("آزمایشی");
  await expect(page.locator("html")).toHaveAttribute("data-cues", "0.76");
  await status.getByRole("button").click();
  await expect(status).toHaveCount(0);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

  test("a sample can be cancelled or played offline with notification access denied", async ({ page, context }) => {
    await page.clock.install();
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => "denied" });
    });
    await page.goto("/route?rideTest=1", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
    await context.setOffline(true);
    const trigger = page.getByRole("button", { name: "تست مقصد" });
    const status = page.getByTestId("ride-status");
    await expect(trigger).toBeVisible();
    await trigger.tap();
    await status.getByRole("button").tap();
    await page.clock.fastForward(11_000);
    expect(await page.locator("html").getAttribute("data-cues")).toBeNull();
    await expect(status).toHaveCount(0);
    await trigger.tap();
    await expect(status).toContainText("۱۰");
    await page.clock.fastForward(10_500);
    await expect(status).toContainText("تجریش");
    await expect(status).toContainText("مقصد شما");
    await expect(page.locator("html")).toHaveAttribute("data-chimed", "yes");
    await expect(page.locator("html")).toHaveAttribute("data-cues", "1.28");
    expect(await page.evaluate(() => sessionStorage.getItem("metto.ride.v1"))).toBeNull();
  });

  test("selected route alerts once per transfer and on arrival without a network", async ({ page, context }) => {
    await context.grantPermissions(["notifications"]);
    await page.clock.install({ time: new Date("2026-12-20T07:30:00Z") });
    await page.goto("/route?from=tajrish&to=tehran-sadeghiyeh", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
    await expect(page.getByTestId("demo-alerts")).toHaveCount(0);
    await context.setOffline(true);
    await page.getByRole("button", { name: "سوار شدم" }).tap();
    const status = page.getByTestId("ride-status");
    await expect(status).toContainText("فعال");
    const plan = await page.evaluate(() => JSON.parse(sessionStorage.getItem("metto.ride.v1")!));
    expect(plan.stops.length).toBeGreaterThan(1);
    const played: string[] = [];
    for (const stop of plan.stops) {
      const remaining = plan.started + (stop.seconds - 120) * 1000 - await page.evaluate(() => Date.now());
      await page.clock.fastForward(remaining + 500);
      await expect(status).toContainText(stop.station);
      played.push(stop.line ? "0.76" : "1.28");
      await expect(page.locator("html")).toHaveAttribute("data-cues", played.join(","));
      if (stop.line) await expect(status).toContainText(stop.direction);
      else await expect(status).toContainText("مقصد شما");
    }
    expect(await page.evaluate(() => sessionStorage.getItem("metto.ride.v1"))).toBeNull();
  });
});

test.describe("Android preview link", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/135.0 Mobile Safari/537.36" });
  test("explicit APK link opts into native delivery only for the current visit", async ({ page }) => {
    await page.goto("/route?rideTest=1&rideApk=1", { waitUntil: "domcontentloaded" });
    const demo = page.getByTestId("demo-alerts");
    await expect(demo.getByRole("checkbox")).toBeChecked();
    await expect(page.getByTestId("ride-status")).toHaveCount(0);
    await expect(page).not.toHaveURL(/rideTest|rideApk/);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("offline-status")).toBeAttached();
    await expect(demo).toHaveCount(0);
  });
});

test("can start a ride cold offline and restore or cancel it after a full tab navigation", async ({ page, context }) => {
  await context.grantPermissions(["notifications"]);
  await page.goto("/route", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await context.setOffline(true);
  const cold = await context.newPage();
  await cold.clock.install({ time: new Date("2026-12-20T07:30:00Z") });
  await cold.goto("/route?from=tajrish&to=tehran-sadeghiyeh", { waitUntil: "domcontentloaded" });
  const board = cold.getByRole("button", { name: "سوار شدم" });
  await expect(board).toBeEnabled();
  await board.click();
  const status = cold.getByTestId("ride-status");
  await expect(status).toContainText("فعال");
  await cold.goto("/stations", { waitUntil: "domcontentloaded" });
  await expect(status).toContainText("فعال");
  await status.getByRole("button").click();
  await expect(status).toHaveCount(0);
  expect(await cold.evaluate(() => sessionStorage.getItem("metto.ride.v1"))).toBeNull();
});
