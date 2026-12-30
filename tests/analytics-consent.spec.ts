import { expect, type Request } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";

const google = /^https:\/\/(?:[^/]+\.)?(?:google-analytics\.com|analytics\.google\.com|googletagmanager\.com|google\.com|doubleclick\.net)\//i;
const choiceKey = "metto.analytics.choice.v1";
const allowedPage = /^https:\/\/metto\.ir\/(?:route|map|stations|nearby|lines|cities|privacy|rate|other)?$/;
const allowedTitle = /^Metto (?:home|route planner|map|stations|nearby|lines|cities|privacy|feedback|other page)$/;

test("analytics choice defaults off and can be changed offline without affecting cached routing", async ({ page, context }) => {
  const attempted: string[] = [];
  await context.route(google, route => { attempted.push(route.request().url()); return route.abort(); });
  await page.clock.setFixedTime(new Date("2026-12-20T07:30:00Z"));
  await page.goto("/route?from=tajrish&to=imam-khomeini", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("analytics-consent")).toBeVisible();
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60_000 });
  await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
  expect(attempted).toHaveLength(0);
  expect((await context.cookies()).filter(c => /^_ga(?:_|$)/.test(c.name))).toHaveLength(0);
  await page.getByTestId("analytics-decline").click();
  await expect(page.getByTestId("analytics-consent")).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("denied");

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("route-departure")).toBeVisible();
    await expect(page.getByTestId("analytics-consent")).toHaveCount(0);
    await page.getByTestId("analytics-settings").first().click();
    await page.getByTestId("analytics-accept").click();
    await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
    expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("granted");
    await page.getByTestId("analytics-settings").first().click();
    await page.getByTestId("analytics-decline").click();
    expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("denied");
  } finally { await context.setOffline(false); }
  await expect(page.locator("#metto-ga4-tag")).toHaveCount(0);
  expect(attempted).toHaveLength(0);
});

function records(request: Request) {
  const url = new URL(request.url());
  const body = request.postData() ?? "";
  return (body ? body.split("\n").filter(Boolean) : [""]).map(line => {
    const result = new URLSearchParams(url.search);
    new URLSearchParams(line).forEach((value, key) => result.set(key, value));
    return result;
  });
}

test.describe("isolated test-stream network", () => {
  // Inspect the real external tag's actual collection requests, not a fake
  // gtag. This test doesn't rely on or alter the app's worker.
  test.use({ serviceWorkers: "block" });

  test("GA4 actual collection is consent-only and sanitized @ga4-test-stream", async ({ page, context, baseURL }) => {
    if (!baseURL || !/^(?:https:\/\/metto-[a-z0-9]+-ali-outsider\.vercel\.app|http:\/\/(?:localhost|127\.0\.0\.1):\d+)\/?$/.test(baseURL)) {
      test.skip(true, "Only run against an isolated Metto Preview or local test build.");
    }
    const events: URLSearchParams[] = [];
    const unsafe: string[] = [];
    const requests: string[] = [];
    let testId: string | null = null;
    let consent = false;
    await context.route(google, async route => {
      const req = route.request();
      const url = new URL(req.url());
      requests.push(url.hostname + url.pathname);
      // Inspect decoded parameters and referrer header BEFORE allowing
      // anything through. Never send raw synthetic route markers, even to
      // the test property. No production collection permitted.
      const decoded = [url.href, req.postData() ?? "", req.headers().referer ?? ""]
        .map(s => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } }).join(" ");
      if (!consent || /GA4_SYNTH_|tajrish|imam-khomeini|تجریش|امام خمینی/i.test(decoded)) {
        unsafe.push("unexpected collection before consent or raw journey detail: " + url.hostname + url.pathname);
        return route.abort();
      }
      if (url.hostname === "www.googletagmanager.com" && url.pathname === "/gtag/js") {
        testId = url.searchParams.get("id");
        if (!testId || !/^G-[A-Z0-9]{4,20}$/.test(testId)) {
          unsafe.push("missing measurement ID"); return route.abort();
        }
        return route.continue();
      }
      if (url.hostname === "www.googletagmanager.com" && url.pathname === "/gtag/destination" && url.searchParams.get("id") === testId) {
        return route.continue();
      }
      if (/\/g\/collect$/.test(url.pathname) && /(?:^|\.)google-analytics\.com$/.test(url.hostname)) {
        const hits = records(req);
        for (const hit of hits) {
          const dl = hit.get("dl");
          const dr = hit.get("dr");
          const dt = hit.get("dt");
          if (!testId || hit.get("tid") !== testId || !dl || !allowedPage.test(dl) ||
            (dr && !allowedPage.test(dr)) || !dt || !allowedTitle.test(dt) ||
            hit.has("uid") || [...hit.keys()].some(k => k.startsWith("up.") || k.startsWith("ep.") || k.startsWith("epn."))) {
            unsafe.push("unexpected GA parameters: " + [...hit.keys()].join(","));
            return route.abort();
          }
        }
        events.push(...hits);
        return route.continue();
      }
      // Suppress other Google/advertising destinations in this test.
      unsafe.push("unexpected Google destination: " + url.hostname + url.pathname);
      return route.abort();
    });
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => "denied" });
    });
    await page.clock.install({ time: new Date("2026-12-30T07:30:00Z") });
    await page.goto("/route?from=tajrish&to=imam-khomeini&lang=en", {
      waitUntil: "domcontentloaded", referer: "https://example.test/GA4_SYNTH_REF?search=GA4_SYNTH_REF_QUERY",
    });
    await expect(page.getByTestId("route-departure")).toBeVisible();
    await expect(page.getByTestId("analytics-consent")).toBeVisible();
    expect(requests).toHaveLength(0);
    expect((await context.cookies()).filter(c => /^_ga(?:_|$)/.test(c.name))).toHaveLength(0);

    // Only fake markers; none of these values may be sent as GA metadata.
    await page.evaluate(() => {
      document.title = "GA4_SYNTH_TITLE";
      history.replaceState(null, "", location.pathname + "?from=GA4_SYNTH_FROM&to=GA4_SYNTH_TO&search=GA4_SYNTH_SEARCH&utm_term=GA4_SYNTH_TERM&gclid=GA4_SYNTH_GCLID#GA4_SYNTH_HASH");
    });
    consent = true;
    await page.getByTestId("analytics-accept").click();
    const tag = page.locator("#metto-ga4-tag");
    if (await tag.count() === 0) test.skip(true, "Build has no approved test measurement ID; no real network verification.");
    await expect(tag).toHaveCount(1);
    const count = (name: string) => events.filter(hit => hit.get("en") === name).length;
    const diagnose = async (stage: string) => {
      const manual = await page.evaluate(() => {
        const queue = Reflect.get(window, "dataLayer") as unknown[] | undefined;
        return queue?.filter(x => x && typeof x === "object" &&
          Reflect.get(x, "0") === "event" && Reflect.get(x, "1") === "page_view").length ?? 0;
      });
      console.log("GA4 pageview checkpoint:", JSON.stringify({stage, manual, actual: count("page_view"),
        pages: events.filter(hit => hit.get("en") === "page_view").map(hit => ({dl: hit.get("dl"), dt: hit.get("dt"), dr: hit.get("dr")}))}));
    };
    await expect.poll(() => count("page_view"), { timeout: 30_000 }).toBe(1);
    expect(unsafe).toEqual([]);
    await diagnose("accepted");

    // Query-only replaceState and time/language effects are not page views.
    await page.evaluate(() => history.replaceState(null, "", location.pathname + "?search=GA4_SYNTH_OTHER"));
    // A real plan change and boarding confirmation, without a push subscription.
    await page.getByRole("button", { name: "Swap", exact: true }).click();
    await expect.poll(() => count("route_planned"), { timeout: 30_000 }).toBe(1);
    await diagnose("plan changed");
    expect(count("page_view")).toBe(1);
    await page.getByRole("button", { name: "On board", exact: true }).click();
    await page.getByTestId("ride-confirm").click();
    await expect.poll(() => count("boarded"), { timeout: 30_000 }).toBe(1);
    await diagnose("boarded");
    expect(count("page_view")).toBe(1);
    const plan = await page.evaluate(() => JSON.parse(sessionStorage.getItem("metto.ride.v1")!));
    const ms = plan.started + (plan.stops[0].seconds - 120) * 1000 - await page.evaluate(() => Date.now());
    await page.clock.fastForward(Math.max(0, ms) + 500);
    await expect.poll(() => count("alert_shown"), { timeout: 30_000 }).toBe(1);
    await diagnose("alert shown");
    expect(count("page_view")).toBe(1);

    await page.evaluate(() => history.pushState(null, "", "/map?op=GA4_SYNTH_COORD"));
    await expect.poll(() => count("page_view"), { timeout: 30_000 }).toBe(2);
    await page.evaluate(() => history.replaceState(null, "", "/map?op=GA4_SYNTH_OTHER#GA4_SYNTH_HASH"));
    await page.clock.fastForward(5_000);
    expect(count("page_view")).toBe(2);
    expect(unsafe).toEqual([]);
    expect(events.filter(hit => hit.get("en") === "page_view").map(hit => hit.get("dl"))).toEqual([
      "https://metto.ir/route", "https://metto.ir/map",
    ]);

    // Withdraw, then navigate and ensure no new measurement requests/cookies.
    await page.getByTestId("analytics-settings").first().click();
    await page.getByTestId("analytics-decline").click();
    consent = false;
    const before = requests.length;
    await page.evaluate(() => history.pushState(null, "", "/stations?search=GA4_SYNTH_WITHDRAWN"));
    await page.clock.fastForward(10_000);
    expect(requests).toHaveLength(before);
    expect((await context.cookies()).filter(c => /^_ga(?:_|$)/.test(c.name))).toHaveLength(0);
    expect(unsafe).toEqual([]);
    console.log("GA4 network verification:", JSON.stringify({
      tagRequests: requests.filter(r => r.endsWith("/gtag/js")).length,
      pageViews: events.filter(hit => hit.get("en") === "page_view").map(hit => ({
        page_location: hit.get("dl"), page_title: hit.get("dt"), page_referrer: hit.get("dr"),
      })),
      eventCounts: Object.fromEntries(["route_planned", "boarded", "alert_shown"].map(name => [name, count(name)])),
      withdrawn: true, cookiesRemoved: true,
    }));
  });
});
