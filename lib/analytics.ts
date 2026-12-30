/** Basic opt-in analytics; the only information passed to GA is a fixed page
 * category and one of three event names. Never send an application payload. */
export const ANALYTICS_CHOICE_KEY = "metto.analytics.choice.v1";
export const ANALYTICS_CHOICE_EVENT = "metto:analytics-choice";
export const SPEED_INSIGHTS_SAMPLE_RATE = 0.1;
export type AnalyticsChoice = "granted" | "denied" | null;
export type AnalyticsEvent = "route_planned" | "boarded" | "alert_shown";

const CANONICAL_ORIGIN = "https://metto.ir";
const CITIES = new Set(["tehran", "mashhad", "isfahan", "tabriz", "shiraz", "cities"]);
const TITLES: Record<string, string> = {
  "/": "Metto home", "/route": "Metto route planner", "/map": "Metto map",
  "/stations": "Metto stations", "/nearby": "Metto nearby", "/lines": "Metto lines",
  "/cities": "Metto cities", "/privacy": "Metto privacy", "/rate": "Metto feedback",
  "/other": "Metto other page",
};

export function analyticsPage(pathname: string) {
  // Fixed labels only, including unknown paths. No city, station, line, query,
  // fragment, place label, time, coordinate or search term reaches a tag.
  const [first = "", second = ""] = pathname.split(/[/?#]/).filter(Boolean);
  const view = CITIES.has(first) ? second || "cities" : first;
  const key = view ? "/" + view : "/";
  const path = Object.prototype.hasOwnProperty.call(TITLES, key) ? key : "/other";
  return { page_location: CANONICAL_ORIGIN + path, page_title: TITLES[path] };
}

/** Vercel SDKs accept a URL rather than separate GA fields. Bucket their URL
 * as well. The canonical origin deliberately avoids internal preview hosts. */
export function analyticsPublicUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? analyticsPage(url.pathname).page_location : null;
  } catch { return null; }
}

let deniedInThisDocument = false;

export function readAnalyticsChoice(): AnalyticsChoice {
  if (typeof window === "undefined") return null;
  if (deniedInThisDocument) return "denied";
  try {
    const value = window.localStorage.getItem(ANALYTICS_CHOICE_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch { return null; }
}

/** Vercel's SDK may collect document.referrer outside beforeSend. Only allow
 * origin-only or empty referrers; drop a hit from a permissive referring site. */
export function analyticsReferrerSafe(referrer: string) {
  if (!referrer) return true;
  try {
    const url = new URL(referrer);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
  } catch { return false; }
}

/** Preview can exercise the SDK integration after consent, but never submit
 * telemetry to the production Vercel project's intake. */
export function speedInsightPage(value: string, referrer: string, host: string, allowed: boolean) {
  if (!allowed || host !== "metto.ir" || !analyticsReferrerSafe(referrer)) return null;
  const url = analyticsPublicUrl(value);
  return url ? { url, route: new URL(url).pathname } : null;
}

export function analyticsAllowed() {
  return typeof window !== "undefined" && window.navigator.onLine !== false &&
    readAnalyticsChoice() === "granted";
}

export function analyticsMeasurementId(host: string, production: string | undefined,
  test: string | undefined, privacyReady: string | undefined): string | null {
  if (privacyReady !== "true") return null;
  // On preview/local a production ID is never selected. Use a separate test
  // property; the test and production IDs must not be the same.
  const value = host === "metto.ir" ? production : test;
  return value && /^G-[A-Z0-9]{4,20}$/.test(value) &&
    (host === "metto.ir" || value !== production) ? value : null;
}

type TagWindow = Window & { dataLayer?: unknown[] };

function measurementId() {
  return analyticsMeasurementId(window.location.hostname,
    process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID,
    process.env.NEXT_PUBLIC_GA4_TEST_MEASUREMENT_ID,
    process.env.NEXT_PUBLIC_GA4_PRIVACY_READY);
}

let loaded = false;
let configured = false;
let initialized = false;
let script: HTMLScriptElement | null = null;
let lastPath: string | null = null;
let previousPage = CANONICAL_ORIGIN + "/";
let currentContext: ReturnType<typeof safeContext> | null = null;
let activeId: string | null = null;

function tag(...args: unknown[]) {
  // gtag's queue expects an Arguments object (as in Google's official snippet).
  // eslint-disable-next-line prefer-rest-params -- preserve Google tag's command format.
  (window as TagWindow).dataLayer!.push(arguments);
  void args;
}

function safeContext() {
  return { ...analyticsPage(window.location.pathname), page_referrer: previousPage };
}

function configure(id: string) {
  if (configured) return;
  Reflect.set(window, `ga-disable-${id}`, false);
  if (!initialized) tag("consent", "default", {
    analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied",
    ad_personalization: "denied",
  });
  tag("set", "ads_data_redaction", true);
  tag("set", "url_passthrough", false);
  tag("set", { ...safeContext(), send_page_view: false });
  if (!initialized) {
    tag("js", new Date());
    tag("config", id, {
    ...safeContext(), send_page_view: false, allow_google_signals: false,
    allow_ad_personalization_signals: false, cookie_domain: "none",
    campaign_id: "not-collected", campaign_source: "not-collected",
    campaign_medium: "not-collected", campaign_name: "not-collected",
    campaign_term: "not-collected", campaign_content: "not-collected",
    cookie_expires: 60 * 60 * 24 * 90, cookie_update: false,
    });
    initialized = true;
  }
  configured = true;
}

function pageView() {
  if (!loaded || !configured || !analyticsAllowed()) return;
  const path = window.location.pathname;
  if (path === lastPath) return; // Includes language/query/history replaceState.
  const context = safeContext();
  lastPath = path;
  currentContext = context;
  tag("set", context);
  // Keep a single config command for the document. The first real GA run
  // produced two page_view hits on the same route despite the local dedupe.
  // Reconfiguring the live tag per navigation can activate another automatic
  // page view; only this explicit event sends a page_view from Metto.
  tag("event", "page_view", context);
  previousPage = context.page_location;
}

/** Called after consent, a pathname change, and return to the foreground.
 * Not installed in the SW: offline activity is skipped, never queued. */
export function syncAnalytics() {
  if (typeof window === "undefined") return;
  if (readAnalyticsChoice() !== "granted") {
    disableAnalytics();
    return;
  }
  const id = measurementId();
  if (!id || !analyticsAllowed()) return;
  if (activeId && activeId !== id) return; // One tag per document.
  activeId = id;
  if (loaded) {
    if (!configured) configure(id);
    pageView();
    return;
  }
  if (script) return;
  Reflect.set(window, `ga-disable-${id}`, false);
  (window as TagWindow).dataLayer ??= [];
  const element = document.createElement("script");
  element.id = "metto-ga4-tag";
  element.async = true;
  element.referrerPolicy = "no-referrer";
  element.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
  element.onload = () => {
    loaded = true;
    // A withdrawal during the request must not configure a loaded tag.
    if (analyticsAllowed()) { configure(id); pageView(); }
    else disableAnalytics();
  };
  element.onerror = () => {
    element.remove();
    script = null; // Only a future navigation/reconnect may retry.
  };
  script = element;
  document.head.appendChild(element);
}

function clearAnalyticsCookies() {
  try {
    for (const part of document.cookie.split(";")) {
      const name = part.trim().split("=")[0];
      if (!/^_ga(?:_[A-Z0-9]+)?$/i.test(name)) continue;
      const expire = name + "=; Max-Age=0; path=/; SameSite=Lax";
      // Host-only, plus any legacy domain cookie on this site's origin.
      document.cookie = expire;
      document.cookie = expire + "; domain=" + window.location.hostname;
      if (window.location.hostname.endsWith(".metto.ir")) {
        document.cookie = expire + "; domain=metto.ir";
      }
    }
  } catch { /* Storage restrictions must never break transit features. */ }
}

function disableAnalytics() {
  const id = activeId ?? measurementId();
  // Google's documented disable flag stops cookie writes and measurement;
  // do not send an advanced-consent-mode denial ping.
  if (id) Reflect.set(window, `ga-disable-${id}`, true);
  if (configured || activeId) {
    configured = false;
    lastPath = null;
    currentContext = null;
    previousPage = CANONICAL_ORIGIN + "/";
    // A pending tag may have been blocked or not yet processed its queue.
    const layer = (window as TagWindow).dataLayer;
    if (layer && !loaded) layer.length = 0;
  }
  clearAnalyticsCookies();
}

export function setAnalyticsChoice(choice: Exclude<AnalyticsChoice, null>) {
  // A failed storage write must not undo an explicit withdrawal.
  deniedInThisDocument = choice === "denied";
  try {
    window.localStorage.setItem(ANALYTICS_CHOICE_KEY, choice);
    deniedInThisDocument = false;
  } catch { deniedInThisDocument = true; }
  syncAnalytics();
  window.dispatchEvent(new Event(ANALYTICS_CHOICE_EVENT));
}

export function subscribeAnalyticsChoice(listener: () => void) {
  const update = () => { syncAnalytics(); listener(); };
  const storage = (event: StorageEvent) => {
    if (event.key === ANALYTICS_CHOICE_KEY || event.key === null) update();
  };
  window.addEventListener(ANALYTICS_CHOICE_EVENT, update);
  window.addEventListener("storage", storage);
  window.addEventListener("online", update);
  window.addEventListener("offline", listener);
  window.addEventListener("pageshow", update);
  document.addEventListener("visibilitychange", update);
  return () => {
    window.removeEventListener(ANALYTICS_CHOICE_EVENT, update);
    window.removeEventListener("storage", storage);
    window.removeEventListener("online", update);
    window.removeEventListener("offline", listener);
    window.removeEventListener("pageshow", update);
    document.removeEventListener("visibilitychange", update);
  };
}

/** Only event names, never station IDs/counts, times or other custom params.
 * No buffering before consent, before tag load, during offline or after opt-out. */
export function trackAnalytics(event: AnalyticsEvent) {
  if (!["route_planned", "boarded", "alert_shown"].includes(event)) return;
  if (!configured || !loaded || !analyticsAllowed()) return;
  pageView();
  // Set safe page metadata on every event using the last accepted route
  // context; never allow implicit document.title/location/referrer defaults.
  if (currentContext) tag("set", currentContext);
  tag("event", event);
}
