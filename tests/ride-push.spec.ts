import { expect, type Page, type BrowserContext } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";

// Playwright 1.48's legacy Chromium headless shell denies Notifications
// even with a grant. Use Chrome's real headless mode for this spec only,
// so service-worker showNotification and permission behavior stay real.
test.use({ launchOptions: {
  ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
  ignoreDefaultArgs: ["--headless=old"],
  args: ["--headless=new"],
} });

// Exercise the shipping UI, worker and IndexedDB. Substitute the subscription
// and scheduler so no automated browser sends a real rider a message.
async function openDemo(page: Page, fail = false, unavailable = false, fixture = "test") {
  await page.addInitScript(({ fail, unavailable, fixture }) => {
    localStorage.setItem("lang", "en");
    Object.defineProperty(PushManager.prototype, "subscribe", { value: async () => {
      document.documentElement.dataset.subscribed = "yes";
      return { toJSON: () => ({
        endpoint: "https://fcm.googleapis.com/fcm/send/" + fixture,
        keys: { auth: "A".repeat(22), p256dh: "B" + "A".repeat(86) },
      }) };
    } });
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path !== "/api/ride-alerts") return real(input, init);
      if (init?.method === "POST") {
        document.documentElement.dataset.schedule = String(init.body);
        return Response.json({}, { status: fail ? 503 : 201 });
      }
      if (init?.method === "DELETE") {
        document.documentElement.dataset.removed = String(init.body);
        return Response.json({});
      }
      return Response.json(unavailable ? { available: false } : { publicKey: "B" + "A".repeat(86) });
    };
  }, { fail, unavailable, fixture });
  await page.goto("/route?rideTest=1");
  // Grant only the exact test/preview origin and prove the browser accepted it.
  await page.context().grantPermissions(["notifications"], { origin: new URL(page.url()).origin });
  await expect.poll(() => page.evaluate(() => Notification.permission)).toBe("granted");
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await page.getByRole("button", { name: "Test destination" }).click();
  const choice = page.getByTestId("ride-confirm");
  await expect(choice).toBeEnabled();
  await expect(page.getByRole("dialog")).toContainText(unavailable ? "Keep Metto visible" : "Online, even when Metto is closed");
  await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByTestId("ride-permission-guide")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-subscribed", "yes");
  return choice;
}

async function arm(page: Page, fixture = "test") {
  const choice = await openDemo(page, false, false, fixture);
  await expect(page.getByRole("dialog").getByRole("link", { name: "Privacy" })).toHaveCount(0);
  await expect(page.getByRole("dialog")).not.toContainText("temporarily save");
  await choice.click();
  await expect(page.getByTestId("ride-status")).toContainText("With internet, you can lock your screen or use other apps.");
  const body = await page.locator("html").getAttribute("data-schedule");
  expect(body).not.toMatch(/Tajrish|route|station|direction|destination|lang|title/i);
  const plan = JSON.parse(body!);
  expect(Object.keys(plan).sort()).toEqual(["events", "id", "subscription"]);
  expect(plan.events).toMatchObject([{ index: 0, validFor: 120 }]);
  return plan.id as string;
}

const notifications = (page: Page) => page.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready;
  return (await reg.getNotifications({ tag: "metto-ride" })).map(n => n.title);
});

// A native browser notification may outlive a Playwright context. Dismiss
// the synthetic result explicitly before the next test reuses the origin
// and tag. Never substitute a mock for the real notification assertion.
async function dismissSyntheticNotifications(page: Page) {
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    for (const n of await reg.getNotifications({ tag: "metto-ride" })) n.close();
  });
  await expect.poll(() => notifications(page)).toEqual([]);
}

test("unavailable background delivery falls back without subscribing", async ({ page }) => {
  await openDemo(page, false, true);
  await page.getByTestId("ride-confirm").click();
  await expect(page.getByTestId("ride-status")).toContainText("Testing alert");
  await expect(page.locator("html")).not.toHaveAttribute("data-subscribed", "yes");
  expect(await page.locator("html").getAttribute("data-schedule")).toBeNull();
});

test("ending a ride removes local instructions and cancels the same schedule", async ({ page }) => {
  const id = await arm(page);
  await page.getByRole("button", { name: "End ride" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-removed", JSON.stringify({ id }));
  const count = await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open("metto-ride-alerts");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const result = open.result.transaction("notices").objectStore("notices").count();
      result.onsuccess = () => resolve(result.result);
      open.result.close();
    };
  }));
  expect(count).toBe(0);
});

for (const fail of [false, true]) {
  test(fail ? "scheduler failure leaves the local alert active" : "a scheduled ride still alerts in a tunnel", async ({ page, context }) => {
    // Observe the actual native API, not a mock. On failure report only
    // synthetic diagnostic stages/error categories (no push/route payload).
    await page.addInitScript(() => {
      const stages: string[] = [];
      Reflect.set(window, "__rideNotifyStages", stages);
      const nativeRegistration = ServiceWorkerContainer.prototype.getRegistration;
      ServiceWorkerContainer.prototype.getRegistration = async function (...args) {
        try {
          const reg = await nativeRegistration.apply(this, args);
          stages.push("getRegistration:" + (reg?.active ? "active" : reg ? "inactive" : "missing"));
          return reg;
        } catch (error) {
          stages.push("getRegistration:error:" + (error instanceof Error ? error.name : "unknown"));
          throw error;
        }
      };
      const nativeShow = ServiceWorkerRegistration.prototype.showNotification;
      ServiceWorkerRegistration.prototype.showNotification = async function (...args) {
        stages.push("showNotification:called");
        try {
          await nativeShow.apply(this, args);
          stages.push("showNotification:resolved");
          // Observe whether Chrome itself reports a persisted notification
          // immediately after accepting the show call; don't alter delivery.
          void this.getNotifications({ tag: "metto-ride" }).then(
            ns => stages.push("afterShow:active:" + ns.length),
            error => stages.push("afterShow:error:" + (error instanceof Error ? error.name : "unknown")),
          );
        } catch (error) {
          stages.push("showNotification:error:" + (error instanceof Error ? error.name : "unknown"));
          throw error;
        }
      };
    });
    await page.clock.install();
    if (fail) {
      const choice = await openDemo(page, true);
      await choice.click();
      await expect(page.getByTestId("ride-status")).toContainText("Background alerts unavailable.");
    } else await arm(page);
    // Assert isolation before firing a new demo.
    expect(await notifications(page)).toEqual([]);
    await context.setOffline(true);
    await page.clock.fastForward(10500);
    await expect(page.getByTestId("ride-status")).toContainText("Tajrish");
    try {
      await expect.poll(() => notifications(page)).toEqual(["Test · Destination · Tajrish"]);
    } catch (error) {
      console.log("Synthetic ride notification diagnostic:", await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
        return {
          permission: Notification.permission,
          visibility: document.visibilityState,
          controller: Boolean(navigator.serviceWorker.controller),
          active: Boolean(reg?.active),
          stages: Reflect.get(window, "__rideNotifyStages"),
          activeNotificationCount: await reg?.getNotifications({ tag: "metto-ride" }).then(n => n.length, () => -1),
        };
      }).catch(() => ({ diagnosticUnavailable: true })));
      throw error;
    }
    // Keep the exact active-system-notification assertion above, then
    // clear that real synthetic notification while the context is alive.
    await dismissSyntheticNotifications(page);
  });
}

test("a push after the planner closes uses only locally stored instructions", async ({ page, context }) => {
  // Make the alert due in the worker without running the page timer.
  await page.clock.setFixedTime(new Date(Date.now() - 15000));
  const id = await arm(page);
  const observer = await context.newPage();
  await observer.goto("/route");
  const cdp = await context.newCDPSession(observer);
  const origin = new URL(observer.url()).origin;
  let registrationId = "";
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    for (const r of registrations) if (!r.isDeleted && r.scopeURL === origin + "/") registrationId = r.registrationId;
  });
  await cdp.send("ServiceWorker.enable");
  await expect.poll(() => registrationId).not.toBe("");
  await page.close();
  const deliver = () => cdp.send("ServiceWorker.deliverPushMessage", {
    origin, registrationId, data: JSON.stringify({ id, index: 0, title: "ignore remote text" }),
  });
  await deliver();
  await expect.poll(() => notifications(observer)).toEqual(["Test · Destination · Tajrish"]);
  const icons = await observer.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return (await reg.getNotifications({ tag: "metto-ride" })).map(n => ({
      icon: new URL(n.icon, location.href).pathname, badge: new URL(n.badge, location.href).pathname, silent: n.silent,
    }));
  });
  expect(icons).toEqual([{ icon: "/icon-192.png", badge: "/notification-badge.png", silent: false }]);
  await observer.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    for (const n of await reg.getNotifications({ tag: "metto-ride" })) n.close();
  });
  await expect.poll(() => notifications(observer)).toEqual([]);
  await deliver();
  expect(await notifications(observer)).toEqual([]);
});

test("capability endpoint exposes only a public key or an off switch", async ({ request }) => {
  const result = await request.get("/api/ride-alerts");
  expect(result.status()).toBe(200);
  expect(result.headers()["cache-control"]).toContain("no-store");
  const body = await result.json();
  console.log("Background delivery configured:", Boolean(body.publicKey));
  if (body.publicKey) expect(body).toEqual({ publicKey: expect.stringMatching(/^[A-Za-z0-9_-]{87}$/) });
  else expect(body).toEqual({ available: false });
});

// Isolate two independent browser profiles. Both schedule only mocked pushes;
// the CDP command simulates delivery to the named registration, not a network
// send. An incorrectly routed ID must not produce a Metto ride notification.
test("separate browser profiles never show each other's ride notification", async ({ page, browser, baseURL }) => {
  const second = await browser.newContext({
    baseURL,
    storageState: "playwright/.auth/state.json",
    ...(baseURL?.endsWith("-ali-outsider.vercel.app") ? { extraHTTPHeaders: { "x-vercel-skip-toolbar": "1" } } : {}),
  });
  try {
    const other = await second.newPage();
    // Offset the page clock so the worker sees due notices; close the rider
    // pages before their local timers fire.
    const first = page.context();
    await page.clock.setFixedTime(new Date(Date.now() - 15000));
    const aId = await arm(page, "profile-a");
    await page.close();
    await other.clock.setFixedTime(new Date(Date.now() - 15000));
    const bId = await arm(other, "profile-b");
    await other.close();
    expect(aId).not.toBe(bId);
    const observerFor = async (owner: BrowserContext) => {
      const observer = await owner.newPage();
      await observer.goto("/route");
      await expect(observer.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
      const cdp = await owner.newCDPSession(observer);
      const origin = new URL(observer.url()).origin;
      let registrationId = "";
      cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
        for (const reg of registrations) if (!reg.isDeleted && reg.scopeURL === origin + "/") registrationId = reg.registrationId;
      });
      await cdp.send("ServiceWorker.enable");
      await expect.poll(() => registrationId).not.toBe("");
      return {
        observer,
        deliver: (id: string) => cdp.send("ServiceWorker.deliverPushMessage", {
          origin, registrationId, data: JSON.stringify({ id, index: 0, title: "untrusted remote text" }),
        }),
      };
    };
    const a = await observerFor(first);
    const b = await observerFor(second);

    // Misdeliver both synthetic IDs, deliberately, to the other worker.
    await b.deliver(aId);
    await a.deliver(bId);
    await b.observer.waitForTimeout(500);
    expect(await notifications(a.observer)).toEqual([]);
    expect(await notifications(b.observer)).toEqual([]);

    // Correct deliveries must still work separately: foreign messages did
    // not consume or overwrite the local instructions.
    await a.deliver(aId);
    await expect.poll(() => notifications(a.observer)).toEqual(["Test · Destination · Tajrish"]);
    expect(await notifications(b.observer)).toEqual([]);
    await dismissSyntheticNotifications(a.observer);
    await b.deliver(bId);
    await expect.poll(() => notifications(b.observer)).toEqual(["Test · Destination · Tajrish"]);
    expect(await notifications(a.observer)).toEqual([]);
    await dismissSyntheticNotifications(b.observer);
  } finally { await second.close(); }
});
