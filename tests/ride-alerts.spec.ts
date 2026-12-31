import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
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
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByTestId("ride-permission-guide")).toHaveCount(0);
  await expect(status).toHaveCount(0);
  await page.getByTestId("ride-confirm").click();
  await expect(status).toContainText("۱۰");
  await page.clock.fastForward(10_500);
  await expect(status).toContainText("صادقیه");
  await expect(status).toContainText("خط ۲");
  await expect(status).toContainText("آزمایشی");
  await expect(page.locator("html")).toHaveAttribute("data-cues", "0.76");
  const close = status.getByRole("button", { name: "بستن", exact: true });
  await expect(close).toBeVisible();
  const tapTarget = await close.boundingBox();
  expect(tapTarget && tapTarget.width >= 44 && tapTarget.height >= 44).toBe(true);
  await close.click();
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
    await expect(page.getByRole("dialog")).toContainText("اعلان‌ها بسته‌اند");
    await expect(page.getByTestId("ride-permission-guide")).toHaveCount(0);
    await page.getByTestId("ride-confirm").tap();
    await status.getByRole("button").tap();
    await page.clock.fastForward(11_000);
    expect(await page.locator("html").getAttribute("data-cues")).toBeNull();
    await expect(status).toHaveCount(0);
    await trigger.tap();
    await expect(page.getByRole("dialog")).toContainText("اعلان‌ها بسته‌اند");
    await expect(page.getByTestId("ride-permission-guide")).toHaveCount(0);
    await page.getByTestId("ride-confirm").tap();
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
    const segments = page.getByTestId("route-segment-card");
    await expect(segments.nth(1)).toBeVisible();
    await expect(page.getByTestId("ride-controls")).toHaveCount(1);
    await segments.first().getByTestId("route-departure").getByRole("button", { name: "سوار شدم" }).tap();
    await expect(page.getByRole("dialog")).toContainText("تعویض قطار");
    await expect(page.getByRole("dialog")).toContainText("صادقیه");
    await expect(page.getByRole("dialog")).toContainText("صفحه روشن بماند");
    await page.getByTestId("ride-confirm").tap();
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
    await demo.getByRole("button", { name: "تست مقصد" }).click();
    await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toContainText("اندروید");
    await expect(page.getByRole("dialog")).not.toContainText("گوشیتون سایلنت نباشه");
    await expect(page.getByTestId("ride-confirm")).toContainText("فعال کردن هشدار");
    await page.getByRole("button", { name: "فعلاً نه" }).click();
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
  await cold.getByTestId("ride-confirm").click();
  const status = cold.getByTestId("ride-status");
  await expect(status).toContainText("فعال");
  await cold.goto("/stations", { waitUntil: "domcontentloaded" });
  await expect(status).toHaveCount(0);
  await cold.goto("/route", { waitUntil: "domcontentloaded" });
  await expect(status).toContainText("فعال");
  await status.getByRole("button").click();
  await expect(status).toHaveCount(0);
  expect(await cold.evaluate(() => sessionStorage.getItem("metto.ride.v1"))).toBeNull();
});

test("the permission request waits for confirmation and dismissal keeps the in-app fallback", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lang", "en");
    Object.defineProperty(Notification, "permission", { get: () => "default" });
    Object.defineProperty(Notification, "requestPermission", { value: () => {
      const data = document.documentElement.dataset;
      data.asks = String(Number(data.asks ?? 0) + 1);
      data.gesture = String(navigator.userActivation.isActive);
      return new Promise(resolve => window.addEventListener("reject-test-prompt", () => resolve("default"), { once: true }));
    } });
  });
  await page.clock.install({ time: new Date("2026-12-20T07:30:00Z") });
  await page.goto("/route?from=tajrish&to=imam-khomeini", { waitUntil: "domcontentloaded" });
  const board = page.getByRole("button", { name: "On board", exact: true });
  await expect(page.getByTestId("route-departure").getByRole("button", { name: "On board" })).toBeEnabled();
  const dialog = page.getByRole("dialog", { name: "Want a chime?" });
  await board.click();
  await expect(dialog).toContainText("2 minutes");
  await expect(dialog).toContainText("Imam Khomeini");
  await expect(dialog).toContainText("Keep Metto visible");
  await expect(dialog).not.toContainText("each transfer");
  await expect(dialog.getByTestId("ride-permission-guide")).toContainText("address bar");
  await page.keyboard.press("Escape");
  await expect(board).toBeFocused();
  await board.click();
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("ride-status")).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("metto.ride.v1"))).toBeNull();
  await board.click();
  expect(await page.locator("html").getAttribute("data-asks")).toBeNull();
  await dialog.getByRole("button", { name: "Start ride alerts" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-asks", "1");
  await expect(page.locator("html")).toHaveAttribute("data-gesture", "true");
  const status = page.getByTestId("ride-status");
  await expect(status.getByTestId("ride-permission-guide")).toContainText("Allow");
  await page.evaluate(() => { window.dispatchEvent(new Event("reject-test-prompt")); });
  await expect(status).toContainText("In-app alerts only");
  await expect(page.getByTestId("ride-permission-guide")).toHaveCount(0);
  await status.getByRole("button", { name: "End ride" }).click();
  await expect(board).toBeVisible();
});

test.describe("compact Persian prompt", () => {
  test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, colorScheme: "dark" });
  test("the boarding button fits beside the first departure, even at 320px", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-20T15:26:00Z"));
    await page.goto("/route?from=aghdasiyeh&to=aliabad", { waitUntil: "domcontentloaded" });
    const header = page.getByTestId("route-departure");
    const button = header.getByRole("button", { name: "سوار شدم" });
    await expect(button).toBeEnabled();
    await button.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    const fits = await header.evaluate(el => {
      const row = el.getBoundingClientRect();
      const btn = el.querySelector("button")!.getBoundingClientRect();
      const time = el.querySelector(".tnum")!.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth && btn.height >= 44 &&
        btn.left >= row.left && btn.right <= time.left && btn.bottom <= row.bottom;
    });
    expect(fits).toBe(true);
    await button.tap();
    await expect(page.getByRole("dialog")).toContainText("علی‌آباد");
  });

  test("the sketch fits on small screens and the prompt is accessible", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => "default" });
    });
    await page.goto("/route?rideTest=1");
    await page.getByRole("button", { name: "تست مقصد" }).tap();
    const dialog = page.getByRole("dialog", { name: "با صدا خبرتان کنیم؟" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("ride-permission-guide")).toBeVisible();
    await expect(dialog).toHaveAccessibleDescription(/برای شنیدن هشدار سفر، گوشیتون سایلنت نباشه/);
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const scan = await new AxeBuilder({ page }).include("dialog[open]")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(scan.violations.filter(v => v.impact && v.impact !== "minor").map(v => v.id)).toEqual([]);
    await dialog.getByRole("button", { name: "بستن" }).tap();
    await expect(page.getByTestId("ride-status")).toHaveCount(0);
  });
});

test.describe("active ride card", () => {
  test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, colorScheme: "dark" });
  test("the next alert estimate and end action stay visible on a compact Persian screen", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => "denied" });
    });
    await page.clock.install({ time: new Date("2026-12-20T07:30:00Z") });
    await page.goto("/route?from=tajrish&to=tehran-sadeghiyeh", { waitUntil: "domcontentloaded" });
    const board = page.getByRole("button", { name: "سوار شدم" });
    await expect(board).toBeEnabled();
    await board.tap();
    await page.getByTestId("ride-confirm").tap();
    const status = page.getByTestId("ride-status");
    await expect(status).toContainText("هشدار بعدی");
    await expect(status).toContainText("دقیقه");
    await expect(status).toContainText("فقط در متو");
    const estimate = status.getByText(/حدود .* دقیقه|کمتر از یک دقیقه/);
    const initialEstimate = await estimate.innerText();
    await page.clock.fastForward(60_000);
    await expect(estimate).not.toHaveText(initialEstimate);
    const end = status.getByRole("button", { name: "پایان سفر" });
    await expect(end).toBeVisible();
    expect(await status.evaluate(el => {
      const button = el.querySelector("button")!.getBoundingClientRect();
      const card = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth && button.height >= 44 && button.left >= card.left && button.right <= card.right;
    })).toBe(true);
    const audit = await new AxeBuilder({ page }).include('[data-testid="ride-status"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(audit.violations.filter(v => v.impact && v.impact !== "minor").map(v => v.id)).toEqual([]);
    await end.tap();
    await expect(status).toHaveCount(0);
    await expect(board).toBeVisible();
  });
});


for (const fa of [false, true]) {
  test(`granted permission selects background mode directly without showing another permission guide (${fa ? "FA" : "EN"})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(fa => {
      localStorage.setItem("lang", fa ? "fa" : "en");
      Object.defineProperty(Notification, "permission", { get: () => "granted" });
      Object.defineProperty(Notification, "requestPermission", { value: () => {
        document.documentElement.dataset.unexpectedPermission = "true";
        return Promise.resolve("granted");
      } });
      Object.defineProperty(PushManager.prototype, "subscribe", { value: async () => ({ toJSON: () => ({
        endpoint: "https://fcm.googleapis.com/fcm/send/test",
        keys: { auth: "A".repeat(22), p256dh: "B" + "A".repeat(86) },
      }) }) });
      const real = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
        if (path !== "/api/ride-alerts") return real(input, init);
        if (init?.method === "POST") {
          document.documentElement.dataset.scheduled = "true";
          return new Promise(resolve => window.addEventListener("complete-synthetic-schedule", () => resolve(Response.json({}, { status: 201 })), { once: true }));
        }
        if (init?.method === "DELETE") return Response.json({});
        return Response.json({ publicKey: "B" + "A".repeat(86) });
      };
    }, fa);
    await page.goto("/route?rideTest=1");
    await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
    await page.getByRole("button", { name: fa ? "تست مقصد" : "Test destination" }).click();
    const dialog = page.getByRole("dialog");
    const background = dialog.getByTestId("ride-confirm");
    await expect(background).toBeEnabled();
    await expect(dialog).toContainText(fa ? "با اینترنت، حتی وقتی متو بسته است" : "Online, even when Metto is closed");
    await expect(dialog).toHaveAccessibleDescription(fa ? /برای شنیدن هشدار سفر، گوشیتون سایلنت نباشه/ : /Keep your device off silent mode to hear ride alerts/);
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await expect(dialog.getByTestId("ride-permission-guide")).toHaveCount(0);
    await expect(dialog.getByRole("link", { name: "Privacy" })).toHaveCount(0);
    await expect(dialog).not.toContainText("temporarily save");
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const audit = await new AxeBuilder({ page }).include("dialog[open]")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(audit.violations.filter(v => v.impact && v.impact !== "minor").map(v => v.id)).toEqual([]);
    await expect(page.locator("html")).not.toHaveAttribute("data-scheduled", "true");
    await background.click();
    const status = page.getByTestId("ride-status");
    await expect(status).toContainText(fa ? "در حال فعال‌سازی هشدار پس‌زمینه" : "Setting up background alerts");
    await expect(status.getByTestId("ride-permission-guide")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-scheduled", "true");
    await page.evaluate(() => window.dispatchEvent(new Event("complete-synthetic-schedule")));
    await expect(status).toContainText(fa ? "اگه اینترنتتون وصله، می‌تونین صفحه رو قفل کنین یا از برنامه‌های دیگه استفاده کنین." : "With internet, you can lock your screen or use other apps.");
    await expect(status).not.toContainText(fa ? "بدون اینترنت" : "Without internet");
    const guidance = status.getByTestId("ride-delivery-guidance");
    const warning = fa ? "ولی گوشیتون سایلنت نباشه." : "Just keep your phone off silent mode.";
    await expect(guidance).toContainText(warning);
    await expect(guidance).toHaveAttribute("data-emphasized", "true");
    await expect(guidance.getByText(warning, { exact: true })).toHaveCSS("font-weight", "700");
    expect(await guidance.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const activeAudit = await new AxeBuilder({ page }).include('[data-testid="ride-delivery-guidance"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(activeAudit.violations.filter(v => v.impact && v.impact !== "minor").map(v => v.id)).toEqual([]);
    await expect(page.locator("html")).not.toHaveAttribute("data-unexpected-permission", "true");
    await status.getByRole("button", { name: fa ? "پایان سفر" : "End ride" }).click();

    if (fa) {
      // The demo must not consume the real onboarding count. Each actual
      // background activation counts once; reloading does not count again.
      const key = "metto.ride.soundTip.v1";
      expect(await page.evaluate(key => localStorage.getItem(key), key)).toBeNull();
      expect(await page.evaluate(key => localStorage.getItem(key + ".demo"), key)).toBe("1");
      await page.clock.setFixedTime(new Date("2026-12-20T07:30:00Z"));
      await page.goto("/route?from=tajrish&to=imam-khomeini", { waitUntil: "domcontentloaded" });
      const board = page.getByRole("button", { name: "سوار شدم", exact: true });
      for (let ride = 1; ride <= 4; ride++) {
        await expect(board).toBeEnabled();
        await page.evaluate(() => delete document.documentElement.dataset.scheduled);
        await board.click();
        await page.getByTestId("ride-confirm").click();
        await expect(status).toContainText("در حال فعال‌سازی هشدار پس‌زمینه");
        await expect(page.locator("html")).toHaveAttribute("data-scheduled", "true");
        await page.evaluate(() => window.dispatchEvent(new Event("complete-synthetic-schedule")));
        await expect(guidance).toContainText(warning);
        await expect(guidance).toHaveAttribute("data-emphasized", String(ride <= 3));
        expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(String(Math.min(ride, 3)));
        if (ride === 1) {
          await page.reload({ waitUntil: "domcontentloaded" });
          await expect(guidance).toHaveAttribute("data-emphasized", "true");
          expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe("1");
        }
        if (ride === 4) {
          await expect(guidance.getByText(warning, { exact: true })).not.toHaveCSS("font-weight", "700");
        }
        await status.getByRole("button", { name: "پایان سفر" }).click();
      }
    }
  });
}

test("a stalled capability check still offers a single local activation", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lang", "en");
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path === "/api/ride-alerts") return new Promise<Response>(() => {});
      return real(input, init);
    };
  });
  await page.clock.install();
  await page.goto("/route?rideTest=1");
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await page.getByRole("button", { name: "Test destination" }).click();
  const dialog = page.getByRole("dialog");
  const start = dialog.getByTestId("ride-confirm");
  await expect(start).toBeDisabled();
  await page.clock.fastForward(5000);
  await expect(start).toBeEnabled();
  await expect(dialog).toContainText("Keep Metto visible");
  await expect(dialog.getByRole("button", { name: "Start ride alerts" })).toHaveCount(1);
  await start.click();
  await expect(page.getByTestId("ride-status")).toContainText("Testing alert");
});


test("local web notifications include the Metto icon and monochrome badge", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lang", "en");
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Object.defineProperty(ServiceWorkerRegistration.prototype, "showNotification", { value: async (_: string, options: NotificationOptions) => {
      document.documentElement.dataset.rideIcons = JSON.stringify({ icon: options.icon, badge: options.badge });
    } });
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => new URL(input instanceof Request ? input.url : input, location.href).pathname === "/api/ride-alerts"
      ? Promise.resolve(Response.json({ available: false })) : real(input, init);
  });
  await page.clock.install();
  await page.goto("/route?rideTest=1");
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await page.getByRole("button", { name: "Test destination" }).click();
  await page.getByTestId("ride-confirm").click();
  await expect(page.getByTestId("ride-status")).toContainText("Testing alert");
  await page.clock.fastForward(10500);
  await expect(page.locator("html")).toHaveAttribute("data-ride-icons", JSON.stringify({ icon: "/icon-192.png", badge: "/notification-badge.png" }));
  // Both images must also remain available after the connection is lost.
  await page.context().setOffline(true);
  const icons = await page.evaluate(async () => Promise.all(["/icon-192.png", "/notification-badge.png"].map(async url => (await fetch(url)).ok)));
  expect(icons).toEqual([true, true]);
});

test("a suspended audio context leaves the system reminder audible and requests vibration", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lang", "en");
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Object.defineProperty(AudioContext.prototype, "state", { get: () => "suspended" });
    Object.defineProperty(ServiceWorkerRegistration.prototype, "showNotification", { value: async (_: string, options: NotificationOptions & { vibrate?: number[]; renotify?: boolean }) => {
      document.documentElement.dataset.rideAttention = JSON.stringify({
        silent: options.silent, vibrate: options.vibrate, renotify: options.renotify,
      });
    } });
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => new URL(input instanceof Request ? input.url : input, location.href).pathname === "/api/ride-alerts"
      ? Promise.resolve(Response.json({ available: false })) : real(input, init);
  });
  await page.clock.install();
  await page.goto("/route?rideTest=1");
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await page.getByRole("button", { name: "Test destination" }).click();
  await page.getByTestId("ride-confirm").click();
  await page.clock.fastForward(10500);
  await expect(page.locator("html")).toHaveAttribute("data-ride-attention", JSON.stringify({ silent: false, vibrate: [250, 100, 250], renotify: true }));
  expect(await page.locator("html").getAttribute("data-chimed")).toBeNull();
});

test("late boarding uses the latest departed train and confirmation does not reset its clock", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "denied" }));
  // Source fixture: Tajrish 10:30 -> Imam Khomeini 11:06, next leaves 10:36.
  await page.clock.install({ time: new Date("2026-12-20T06:30:00Z") });
  await page.goto("/route?from=tajrish&to=imam-khomeini", { waitUntil: "domcontentloaded" });
  const board = page.getByRole("button", { name: "سوار شدم", exact: true });
  await expect(board).toBeEnabled();
  await page.clock.fastForward(31 * 60_000 + 30_000);
  await board.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.clock.fastForward(15_000);
  await page.getByTestId("ride-confirm").click();
  await expect(page.getByTestId("ride-status")).toBeVisible();
  const session = await page.evaluate(() => JSON.parse(sessionStorage.getItem("metto.ride.v1")!));
  expect(session.stops).toHaveLength(1);
  const scheduledArrival = new Date("2026-12-20T07:36:00Z").getTime();
  expect(Math.abs(session.started + session.stops[0].seconds * 1000 - scheduledArrival)).toBeLessThan(2000);
});

test("last train can still start alerts within the two-minute published grace", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "denied" }));
  // Last departure 22:00 -> 22:36 Tehran (18:30 -> 19:06 UTC).
  await page.clock.install({ time: new Date("2026-12-20T18:31:00Z") });
  await page.goto("/route?from=tajrish&to=imam-khomeini", { waitUntil: "domcontentloaded" });
  const board = page.getByRole("button", { name: "سوار شدم", exact: true });
  await expect(board).toBeEnabled();
  await board.click();
  await page.getByTestId("ride-confirm").click();
  await expect(page.getByTestId("ride-status")).toBeVisible();
  const session = await page.evaluate(() => JSON.parse(sessionStorage.getItem("metto.ride.v1")!));
  expect(Math.abs(session.started + session.stops[0].seconds * 1000 - new Date("2026-12-20T19:06:00Z").getTime())).toBeLessThan(2000);
});

// The indicator must not restart the ride when changing tabs. Actual
// transfer/arrival notices expand even on a non-planner view.
for (const fa of [true, false]) {
  test(`hidden waiting ride on other tabs keeps its timer and alerts (${fa ? "FA" : "EN"})`, async ({ page, context }) => {
    await page.setViewportSize(fa ? { width: 320, height: 568 } : { width: 1280, height: 800 });
    await page.addInitScript(fa => {
      localStorage.setItem("lang", fa ? "fa" : "en");
      localStorage.setItem("metto.analytics.choice.v1", "denied");
      Object.defineProperty(Notification, "permission", { get: () => "denied" });
    }, fa);
    await page.clock.install({ time: new Date("2026-12-20T07:30:00Z") });
    await page.goto("/route?from=tajrish&to=tehran-sadeghiyeh", { waitUntil: "domcontentloaded" });
    // Work offline so the synthetic ride never schedules a live push.
    await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
    await context.setOffline(true);
    const status = page.getByTestId("ride-status");
    const confirm = page.getByTestId("ride-confirm");
    const board = page.getByRole("button", { name: fa ? "سوار شدم" : "On board", exact: true });
    await expect(board).toBeEnabled();
    await board.click();
    await confirm.click();
    await expect(status).toHaveAttribute("data-ride-layout", "full");
    const readRide = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("metto.ride.v1")!));
    const ride = await readRide();
    expect(ride.stops.length).toBeGreaterThan(1);
    // Tablet-width regression from the reported 747px screenshot: the
    // waiting card and planner column have identical horizontal boundaries.
    for (const width of [320, 747, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(async () => {
        const card = await status.locator(":scope > div").boundingBox();
        const column = await page.getByTestId("route-content-column").boundingBox();
        return !!card && !!column && Math.abs(card.x - column.x) <= 1 && Math.abs(card.width - column.width) <= 1;
      }).toBe(true);
    }
    await page.setViewportSize(fa ? { width: 320, height: 568 } : { width: 1280, height: 800 });
    for (const path of ["/map", "/nearby", "/stations"]) {
      const nav = page.locator(fa ? "footer.fixed nav" : 'nav[aria-label="Main"]');
      await nav.locator(`a[href="${path}"], a[href^="${path}?"]`).click();
      await expect(page).toHaveURL(new RegExp(path + "(?:\\?|$)"));
      await expect(status).toHaveCount(0);
      expect((await readRide()).started).toBe(ride.started);
    }
    const nav = page.locator(fa ? "footer.fixed nav" : 'nav[aria-label="Main"]');
    await nav.locator('a[href="/route"], a[href^="/route?"]').click();
    await expect(status).toBeVisible();
    expect((await readRide()).started).toBe(ride.started);
    await expect(status).toContainText(ride.stops[0].station);
    await expect(status.getByRole("button", { name: fa ? "پایان سفر" : "End ride" })).toBeVisible();
    const audit = await new AxeBuilder({ page }).include('[data-testid="ride-status"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(audit.violations.filter(v => v.impact && v.impact !== "minor").map(v => v.id)).toEqual([]);
    await nav.locator('a[href="/stations"], a[href^="/stations?"]').click();
    await expect(status).toHaveCount(0);
    for (const stop of ride.stops) {
      const remaining = ride.started + (stop.seconds - 120) * 1000 - await page.evaluate(() => Date.now());
      await page.clock.fastForward(Math.max(0, remaining) + 500);
      await expect(status).toHaveAttribute("data-ride-layout", "full");
      await expect(status).toContainText(stop.station);
      if (stop.line) await expect(status).toContainText(stop.direction);
    }
    await status.getByRole("button", { name: fa ? "بستن" : "Dismiss", exact: true }).click();
    await expect(status).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem("metto.ride.v1"))).toBeNull();
  });
}
