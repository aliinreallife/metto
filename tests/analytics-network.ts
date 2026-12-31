import { expect, type Request } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";

const google = /^https:\/\/(?:[^/]+\.)?(?:google-analytics\.com|analytics\.google\.com|googletagmanager\.com|google\.com|doubleclick\.net)\//i;
const allowedPage = /^https:\/\/metto\.ir\/(?:route|map|stations|nearby|lines|cities|privacy|rate|other)?$/;
const allowedTitle = /^Metto (?:home|route planner|map|stations|nearby|lines|cities|privacy|feedback|other page)$/;
// Public synthetic-only stream explicitly approved for this test.
// Independent of the build config and intercepted request: never learn the expected ID from traffic.
const EXPECTED_TEST_ID = "G-TFKXRJM9VT";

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
      throw new Error("Required GA4 network test must target an isolated Metto Preview or local test build.");
    }
    const events: URLSearchParams[] = [];
    const unsafe: string[] = [];
    const requests: string[] = [];
    let tagSeen = false;
    const acceptedResponses: number[] = [];
    let allowedCollections = 0;
    context.on("response", response => {
      const url = new URL(response.url());
      if (/\/g\/collect$/.test(url.pathname) && /(?:^|\.)google-analytics\.com$/.test(url.hostname)) acceptedResponses.push(response.status());
    });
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
        if (url.searchParams.getAll("id").length !== 1 || url.searchParams.get("id") !== EXPECTED_TEST_ID) {
          unsafe.push("unexpected test tag ID"); return route.abort();
        }
        tagSeen = true;
        return route.continue();
      }
      if (url.hostname === "www.googletagmanager.com" && url.pathname === "/gtag/destination" && tagSeen && url.searchParams.getAll("id").length === 1 && url.searchParams.get("id") === EXPECTED_TEST_ID) {
        return route.continue();
      }
      if (/\/g\/collect$/.test(url.pathname) && /(?:^|\.)google-analytics\.com$/.test(url.hostname)) {
        const allIds = [
          ...url.searchParams.getAll("tid"),
          ...(req.postData() ?? "").split("\n").flatMap(line => new URLSearchParams(line).getAll("tid")),
        ];
        if (!allIds.length || allIds.some(id => id !== EXPECTED_TEST_ID)) {
          unsafe.push("unexpected collected stream ID"); return route.abort();
        }
        const hits = records(req);
        for (const hit of hits) {
          const dl = hit.get("dl");
          const dr = hit.get("dr");
          const dt = hit.get("dt");
          if (!tagSeen || hit.get("tid") !== EXPECTED_TEST_ID || !dl || !allowedPage.test(dl) ||
            (dr && !allowedPage.test(dr)) || !dt || !allowedTitle.test(dt) ||
            hit.has("uid") || [...hit.keys()].some(k => k.startsWith("up.") || k.startsWith("ep.") || k.startsWith("epn."))) {
            unsafe.push("unexpected GA parameters: " + [...hit.keys()].join(","));
            return route.abort();
          }
        }
        events.push(...hits);
        allowedCollections += 1;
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
    await page.goto("/route?lang=en&rideTest=1", {
      waitUntil: "domcontentloaded", referer: "https://example.test/GA4_SYNTH_REF?search=GA4_SYNTH_REF_QUERY",
    });
    await expect(page.locator("#origin-combobox")).toBeVisible();
    await expect(page.getByTestId("analytics-consent")).toBeVisible();
    expect(requests).toHaveLength(0);
    expect((await context.cookies()).filter(c => /^_ga(?:_|$)/.test(c.name))).toHaveLength(0);

    // Only fake markers; none of these values may be sent as GA metadata.
    await page.evaluate(() => {
      document.title = "GA4_SYNTH_TITLE";
      history.replaceState(null, "", location.pathname + "?lang=en&rideTest=1&search=GA4_SYNTH_SEARCH&utm_term=GA4_SYNTH_TERM&gclid=GA4_SYNTH_GCLID#GA4_SYNTH_HASH");
    });
    consent = true;
    await page.getByTestId("analytics-accept").click();
    const tag = page.locator("#metto-ga4-tag");
    await expect(tag, "Required configured synthetic test tag").toHaveCount(1);
    await expect(tag).toHaveAttribute("src", "https://www.googletagmanager.com/gtag/js?id=" + EXPECTED_TEST_ID);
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
    // Plan a real journey after opting in; actual station pair remains private.
    for (const [field, station] of [["origin", "Tajrish"], ["dest", "Imam Khomeini"]]) {
      await page.locator("#" + field + "-combobox").click();
      const input = page.locator("#" + field + "-combobox-input");
      await input.fill(station);
      const list = page.locator("#" + await input.getAttribute("aria-controls"));
      await list.getByRole("option").first().click();
    }
    await expect(page.getByTestId("route-departure")).toBeVisible();
    await expect.poll(() => count("route_planned"), { timeout: 30_000 }).toBe(1);
    await diagnose("plan changed");
    expect(count("page_view")).toBe(1);
    const board = page.getByRole("button", { name: "On board", exact: true });
    const dialog = page.getByRole("dialog", { name: "Want a chime?" });
    // Cancellation and a stale prompt must not produce boarded or create a ride.
    await board.click();
    await dialog.getByRole("button", { name: "Not now" }).click();
    await expect(dialog).toHaveCount(0);
    await page.clock.fastForward(1_000);
    expect(count("boarded")).toBe(0);
    expect(await page.evaluate(() => sessionStorage.getItem("metto.ride.v1"))).toBeNull();
    await board.click();
    await expect(dialog).toBeVisible();
    // Set the wall clock ahead while the confirmation stays open, without
    // executing timer callbacks that could replace the original route card.
    const beforeExpiry = await page.evaluate(() => Date.now());
    await page.clock.setSystemTime(beforeExpiry + 3 * 60 * 60_000);
    await page.getByTestId("ride-confirm").click();
    await expect(page.getByText("Ride timing unavailable.", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("metto.ride.v1"))).toBeNull();
    expect(count("boarded")).toBe(0);
    await page.clock.setSystemTime(beforeExpiry);
    await board.click();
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
    // Real trip has finished after its arrival warning. Demo confirmation
    // and demo chime must leave both measurement counts unchanged.
    await page.getByTestId("ride-status").getByRole("button", { name: "Dismiss", exact: true }).click();
    await page.getByTestId("demo-alerts").getByRole("button", { name: "Test destination" }).click();
    await page.getByTestId("ride-confirm").click();
    await page.clock.fastForward(10_500);
    await expect(page.getByTestId("ride-status")).toContainText("Test");
    expect(count("boarded")).toBe(1);
    expect(count("alert_shown")).toBe(1);

    await page.evaluate(() => history.pushState(null, "", "/map?op=GA4_SYNTH_COORD"));
    await expect.poll(() => count("page_view"), { timeout: 30_000 }).toBe(2);
    await page.evaluate(() => history.replaceState(null, "", "/map?op=GA4_SYNTH_OTHER#GA4_SYNTH_HASH"));
    await page.clock.fastForward(5_000);
    expect(count("page_view")).toBe(2);
    expect(unsafe).toEqual([]);
    expect(events.filter(hit => hit.get("en") === "page_view").map(hit => hit.get("dl"))).toEqual([
      "https://metto.ir/route", "https://metto.ir/map",
    ]);

    expect(requests.filter(r => r.endsWith("/gtag/js"))).toHaveLength(1);
    expect(tagSeen).toBe(true);
    expect(count("route_planned")).toBe(1);
    expect(count("boarded")).toBe(1);
    expect(count("alert_shown")).toBe(1);
    await expect.poll(() => allowedCollections - acceptedResponses.length, { timeout: 30_000 }).toBe(0);
    expect(allowedCollections).toBeGreaterThan(0);
    expect(acceptedResponses.every(status => status >= 200 && status < 300)).toBe(true);

    // The standalone privacy page is the only settings entry point. A new
    // document may load the single tag again, and record one privacy view.
    await page.goto("/privacy", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#metto-ga4-tag")).toHaveCount(1);
    await expect.poll(() => count("page_view"), { timeout: 30_000 }).toBe(3);
    expect(events.filter(hit => hit.get("en") === "page_view").map(hit => hit.get("dl"))).toEqual([
      "https://metto.ir/route", "https://metto.ir/map", "https://metto.ir/privacy",
    ]);
    await expect.poll(() => allowedCollections - acceptedResponses.length, { timeout: 30_000 }).toBe(0);
    // Withdraw, then navigate and ensure no new measurement requests/cookies.
    await page.getByTestId("analytics-settings").click();
    await page.getByTestId("analytics-decline").click();
    consent = false;
    const before = requests.length;
    await page.evaluate(() => history.pushState(null, "", "/stations?search=GA4_SYNTH_WITHDRAWN"));
    await page.clock.fastForward(10_000);
    expect(requests).toHaveLength(before);
    expect((await context.cookies()).filter(c => /^_ga(?:_|$)/.test(c.name))).toHaveLength(0);
    expect(unsafe).toEqual([]);
    expect(count("page_view")).toBe(3);
    expect(count("route_planned")).toBe(1);
    expect(count("boarded")).toBe(1);
    expect(count("alert_shown")).toBe(1);
    console.log("GA4 network verification:", JSON.stringify({
      tagRequests: requests.filter(r => r.endsWith("/gtag/js")).length,
      pageViews: events.filter(hit => hit.get("en") === "page_view").map(hit => ({
        page_location: hit.get("dl"), page_title: hit.get("dt"), page_referrer: hit.get("dr"),
      })),
      eventCounts: Object.fromEntries(["route_planned", "boarded", "alert_shown"].map(name => [name, count(name)])),
      collectionResponses: acceptedResponses,
      withdrawn: true, cookiesRemoved: true,
    }));
  });
});
