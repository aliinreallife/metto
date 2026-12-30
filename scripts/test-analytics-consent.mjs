// Dependency-free regression checks: Node 24 strips the runtime's TS types.
// All requests and cookies simulated in memory. No network or real GA ID.
import assert from "node:assert/strict";
import { test } from "node:test";

let counter = 0;
const TEST_ID = "G-FAKESYNTH";
async function setup({ online = true, saved = null, ready = "true", production = "G-PRODFAKE", testId = TEST_ID, host = "localhost" } = {}) {
  process.env.NEXT_PUBLIC_GA4_PRIVACY_READY = ready;
  process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID = production;
  process.env.NEXT_PUBLIC_GA4_TEST_MEASUREMENT_ID = testId;
  const storage = new Map();
  if (saved) storage.set("metto.analytics.choice.v1", saved);
  const cookies = new Map([["route.seen", "1"]]);
  const scripts = [];
  const win = new EventTarget();
  Object.assign(win, {
    location: { hostname: host, pathname: "/route", search: "?from=PRIVATE_ORIGIN&to=PRIVATE_DEST&op=PRIVATE_COORD", hash: "#PRIVATE_HASH" },
    navigator: { onLine: online },
    localStorage: {
      getItem(key) { return storage.get(key) ?? null; },
      setItem(key, value) { storage.set(key, value); },
    },
  });
  const doc = new EventTarget();
  Object.defineProperty(doc, "cookie", {
    get() { return [...cookies].map(([k, v]) => k + "=" + v).join("; "); },
    set(string) {
      const [key, value] = string.split(";")[0].split("=");
      if (string.includes("Max-Age=0")) cookies.delete(key);
      else cookies.set(key, value);
    },
  });
  Object.assign(doc, {
    title: "PRIVATE_TITLE", referrer: "https://example.test/PRIVATE_REF?secret=PRIVATE_QUERY",
    head: { appendChild(el) { scripts.push(el); } },
    createElement() { return { remove() { scripts.splice(scripts.indexOf(this), 1); } }; },
  });
  globalThis.window = win;
  globalThis.document = doc;
  const ga = await import("../lib/analytics.ts?case=" + ++counter);
  const commands = () => (win.dataLayer ?? []).map(args => Array.from(args));
  const events = () => commands().filter(args => args[0] === "event");
  return { ga, win, doc, cookies, scripts, storage, commands, events };
}
test("no tag, commands or GA cookies before affirmative consent; decline persists", async () => {
  const { ga, scripts, events, cookies, storage } = await setup();
  ga.syncAnalytics();
  ga.trackAnalytics("route_planned");
  assert.equal(scripts.length, 0);
  assert.equal(events().length, 0);
  assert.deepEqual([...cookies.keys()], ["route.seen"]);
  ga.setAnalyticsChoice("denied");
  assert.equal(storage.get(ga.ANALYTICS_CHOICE_KEY), "denied");
  assert.equal(scripts.length, 0);
});
test("one tag; sanitized page metadata and no custom parameters", async () => {
  const { ga, win, scripts, commands, events } = await setup();
  ga.setAnalyticsChoice("granted");
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, "https://www.googletagmanager.com/gtag/js?id=" + TEST_ID);
  assert.equal(scripts[0].referrerPolicy, "no-referrer");
  ga.trackAnalytics("route_planned"); // drop before load, do not buffer
  scripts[0].onload();
  ga.syncAnalytics();
  ga.syncAnalytics();
  assert.equal(scripts.length, 1);
  assert.equal(events().filter(e => e[1] === "page_view").length, 1);
  ga.trackAnalytics("route_planned");
  ga.trackAnalytics("boarded");
  ga.trackAnalytics("alert_shown");
  ga.trackAnalytics("private_event");
  win.location.pathname = "/tehran/stations/PRIVATE_STATION";
  ga.syncAnalytics();
  win.location.search = "?from=PRIVATE_OTHER";
  ga.syncAnalytics();
  win.location.pathname = "/map";
  ga.syncAnalytics();
  win.location.pathname = "/route";
  ga.syncAnalytics();
  assert.deepEqual(events().filter(e => e[1] === "page_view").map(e => e[2].page_location), [
    "https://metto.ir/route", "https://metto.ir/stations", "https://metto.ir/map", "https://metto.ir/route",
  ]);
  assert.deepEqual(events().filter(e => e[1] !== "page_view"), [
    ["event", "route_planned"], ["event", "boarded"], ["event", "alert_shown"],
  ]);
  assert.equal(JSON.stringify(commands()).includes("PRIVATE_"), false);
  const config = commands().find(e => e[0] === "config")[2];
  assert.equal(config.send_page_view, false);
  assert.equal(config.allow_google_signals, false);
  assert.equal(config.allow_ad_personalization_signals, false);
  assert.equal(commands().filter(e => e[0] === "js").length, 1);
  assert.equal(commands().filter(e => e[0] === "config").length, 1);
});
test("withdrawal disables Google and clears only GA cookies; reaccept does not load a second tag", async () => {
  const { ga, win, scripts, cookies, events, commands } = await setup({ saved: "granted" });
  ga.syncAnalytics();
  scripts[0].onload();
  cookies.set("_ga", "random");
  cookies.set("_ga_TFKXRJM9VT", "random-session");
  const count = events().length;
  ga.setAnalyticsChoice("denied");
  assert.equal(win["ga-disable-" + TEST_ID], true);
  assert.deepEqual([...cookies.keys()], ["route.seen"]);
  ga.trackAnalytics("alert_shown");
  win.location.pathname = "/map";
  ga.syncAnalytics();
  assert.equal(events().length, count);
  ga.setAnalyticsChoice("granted");
  assert.equal(win["ga-disable-" + TEST_ID], false);
  assert.equal(scripts.length, 1);
  assert.equal(commands().filter(e => e[0] === "js").length, 1);
  assert.equal(commands().filter(e => e[0] === "config").length, 1);
  assert.equal(events().length, count + 1);
});
test("withdraw during first script request: no queued config, no events", async () => {
  const { ga, win, commands, scripts } = await setup();
  ga.setAnalyticsChoice("granted");
  ga.setAnalyticsChoice("denied");
  scripts[0].onload();
  assert.equal(commands().length, 0);
  assert.equal(win["ga-disable-" + TEST_ID], true);
});
test("cross-tab withdrawal and stored denial on reopen", async () => {
  const { ga, win, storage, scripts, events } = await setup({ saved: "granted" });
  const unsubscribe = ga.subscribeAnalyticsChoice(() => {});
  ga.syncAnalytics();
  scripts[0].onload();
  const count = events().length;
  storage.set(ga.ANALYTICS_CHOICE_KEY, "denied");
  const e = new Event("storage");
  Object.defineProperty(e, "key", { value: ga.ANALYTICS_CHOICE_KEY });
  win.dispatchEvent(e);
  ga.trackAnalytics("boarded");
  assert.equal(win["ga-disable-" + TEST_ID], true);
  assert.equal(events().length, count);
  unsubscribe();
  const next = await setup({ saved: "denied" });
  next.ga.syncAnalytics();
  assert.equal(next.scripts.length, 0);
});
test("offline opt-in and offline navigation skip events; reconnect measures current page only", async () => {
  const { ga, win, scripts, events } = await setup({ online: false });
  const unsubscribe = ga.subscribeAnalyticsChoice(() => {});
  ga.setAnalyticsChoice("granted");
  ga.trackAnalytics("route_planned");
  win.location.pathname = "/map";
  ga.syncAnalytics();
  assert.equal(scripts.length, 0);
  win.navigator.onLine = true;
  win.dispatchEvent(new Event("online"));
  scripts[0].onload();
  assert.deepEqual(events().map(e => e[1]), ["page_view"]);
  assert.equal(events()[0][2].page_location, "https://metto.ir/map");
  win.navigator.onLine = false;
  win.location.pathname = "/stations";
  ga.syncAnalytics();
  ga.trackAnalytics("boarded");
  assert.equal(events().length, 1);
  ga.setAnalyticsChoice("denied");
  win.navigator.onLine = true;
  win.dispatchEvent(new Event("online"));
  assert.equal(events().length, 1);
  unsubscribe();
});
test("configuration fails closed and preview never gets production ID", async () => {
  for (const options of [{ ready: "false" }, { testId: "" }, { testId: "G-PRODFAKE" }, { testId: "invalid" }]) {
    const { ga, scripts } = await setup(options);
    ga.setAnalyticsChoice("granted");
    assert.equal(scripts.length, 0);
  }
  const { ga, scripts } = await setup({ host: "metto.ir", production: "" });
  ga.setAnalyticsChoice("granted");
  assert.equal(scripts.length, 0);
});
test("storage write failure cannot reactivate analytics after attempted withdrawal", async () => {
  const { ga, win, scripts, events } = await setup({ saved: "granted" });
  ga.syncAnalytics();
  scripts[0].onload();
  const count = events().length;
  win.localStorage.setItem = () => { throw Error("storage unavailable"); };
  ga.setAnalyticsChoice("denied");
  ga.trackAnalytics("boarded");
  assert.equal(ga.readAnalyticsChoice(), "denied");
  assert.equal(win["ga-disable-" + TEST_ID], true);
  assert.equal(events().length, count);
});
test("unknown paths, city station and line paths, and referrers never disclose strings", async () => {
  const { ga } = await setup();
  assert.deepEqual(ga.analyticsPage("/tehran/stations/PRIVATE_NAME"), {
    page_location: "https://metto.ir/stations", page_title: "Metto stations",
  });
  assert.equal(ga.analyticsPublicUrl("https://example.test/PRIVATE_NAME?from=PRIVATE_QUERY"), "https://metto.ir/other");
  assert.equal(ga.analyticsPage("/tehran/lines/PRIVATE_LINE").page_location, "https://metto.ir/lines");
  assert.equal(ga.analyticsReferrerSafe("https://example.test/PRIVATE_NAME?from=PRIVATE_QUERY"), false);
  assert.equal(ga.analyticsReferrerSafe("https://example.test/"), true);
  assert.equal(ga.analyticsReferrerSafe(""), true);
});

test("speed insights preserves consent-only 10% sampling and sanitizes production only", async () => {
  const {ga} = await setup();
  const url = "https://metto.ir/tehran/stations/PRIVATE_STATION?from=PRIVATE_QUERY";
  assert.equal(ga.SPEED_INSIGHTS_SAMPLE_RATE, 0.1);
  assert.equal(ga.speedInsightPage(url, "", "metto.ir", false), null);
  assert.equal(ga.speedInsightPage(url, "", "preview.vercel.app", true), null);
  assert.equal(ga.speedInsightPage(url, "https://example.test/PRIVATE_REF?x=y", "metto.ir", true), null);
  assert.deepEqual(ga.speedInsightPage(url, "", "metto.ir", true), {url:"https://metto.ir/stations", route:"/stations"});
});
