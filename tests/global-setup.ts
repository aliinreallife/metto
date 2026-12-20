import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { classifySwProbeResponse, isExpectedPreviewUrl } from "../lib/offline/preview-auth-probe";

// One-time bypass-cookie bootstrap for Vercel Deployment Protection.
//
// Background: page-context `extraHTTPHeaders` (OIDC identity, bypass
// header) cover page-initiated requests, but browser-initiated requests —
// notably the service-worker script/update fetches — don't carry them, so
// the gate can reject exactly the worker while the app itself loads. A
// bypass COOKIE, once stamped, is attached by the browser to EVERY request
// class for the host, closing that gap.
//
// A stamped cookie name alone does NOT prove browser access to `/sw.js`, so
// after stamping we probe `fetch('/sw.js', { redirect: 'manual' })` AND
// perform a real `navigator.serviceWorker.register('/sw.js')` in a headerless
// Chromium context. Failure aborts setup immediately instead of letting
// offline shards time out for 30 minutes.
//
// Behavior:
// - VERCEL_AUTOMATION_BYPASS_SECRET absent (normal local runs): writes an
//   empty storage state and does nothing else — suite behavior identical.
// - Present (CI): visits the cookie-setting endpoint once, verifies browser
//   cookie-only access to `/sw.js`, then persists the resulting storage for
//   all tests in this run.
// - The secret is never printed and never written to disk; only the
//   resulting (opaque) cookies land in the run-scoped state file, which is
//   gitignored (see .gitignore: playwright/.auth/).
const AUTH_DIR = join(process.cwd(), "playwright", ".auth");
const STATE_PATH = join(AUTH_DIR, "state.json");

async function globalSetup(): Promise<void> {
  await mkdir(AUTH_DIR, { recursive: true });
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (!secret) {
    await writeFile(STATE_PATH, JSON.stringify({ cookies: [], origins: [] }));
    return;
  }
  const baseURL = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      const url =
        `${baseURL}/?x-vercel-set-bypass-cookie=true` +
        `&x-vercel-protection-bypass=${encodeURIComponent(secret)}`;
      const response = await page
        .goto(url, { waitUntil: "domcontentloaded", timeout: 60000 })
        .catch(() => null);
      // Observability only (never the secret, never values, never the
      // body): always report the endpoint status plus whether a bypass
      // cookie is actually present afterwards. A 302 here sets NO cookie —
      // only names are logged, values never leave the browser profile.
      const status = response?.status() ?? -1;
      const names = (await context.cookies()).map((c) => c.name);
      const stamped = names.some((n) => /vercel|bypass/i.test(n));
      console.log(
        `[auth-setup] cookie endpoint HTTP ${status}; bypass cookie present: ${stamped} (cookies: ${names.join(",") || "none"})`,
      );
      await context.storageState({ path: STATE_PATH });
    } finally {
      await context.close();
    }

    // Verify browser cookie-only access to `/sw.js` in a fresh context with
    // ZERO extraHTTPHeaders (proving browser-initiated SW fetches succeed on
    // cookies alone, without relying on short-lived OIDC/page headers).
    const verifyContext = await browser.newContext({ storageState: STATE_PATH });
    try {
      const verifyPage = await verifyContext.newPage();
      await verifyPage.goto(`${baseURL}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
      if (!isExpectedPreviewUrl(verifyPage.url(), baseURL, "/")) {
        throw new Error(
          `[auth-setup] cookie-only browser navigation to / left preview origin (landed on ${new URL(verifyPage.url()).origin})`,
        );
      }
      const swProbe = await verifyPage.evaluate(async () => {
        const res = await fetch("/sw.js", { redirect: "manual", credentials: "include" });
        return {
          status: res.status,
          type: res.type,
          redirected: res.redirected,
          contentType: res.headers.get("content-type"),
        };
      });
      const verdict = classifySwProbeResponse(swProbe);
      if (!verdict.ok) {
        throw new Error(
          `[auth-setup] cookie-only browser GET /sw.js failed (${verdict.reason}); cannot run offline E2E suite against protected preview`,
        );
      }
      const regResult = await verifyPage.evaluate(async () => {
        try {
          const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
          const state =
            reg.active?.state ?? reg.waiting?.state ?? reg.installing?.state ?? "registered";
          await reg.unregister();
          return { ok: true as const, state };
        } catch (err) {
          return {
            ok: false as const,
            error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
          };
        }
      });
      if (!regResult.ok) {
        throw new Error(
          `[auth-setup] browser serviceWorker.register('/sw.js') failed (${regResult.error})`,
        );
      }
      console.log(
        `[auth-setup] cookie-only browser /sw.js verified (HTTP 200 JS; register: ${regResult.state})`,
      );
    } finally {
      await verifyContext.close();
    }
  } finally {
    await browser.close();
  }
}

export default globalSetup;
