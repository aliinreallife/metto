import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { classifySwProbeResponse, isExpectedPreviewUrl } from "../lib/offline/preview-auth-probe";

// Exchange the project automation secret once, without putting it in
// browser URLs, traces, navigation history or cross-origin requests.
// Prove a fresh browser context can register the worker using cookies only.
const AUTH_DIR = join(process.cwd(), "playwright", ".auth");
const STATE_PATH = join(AUTH_DIR, "state.json");

async function globalSetup(): Promise<void> {
  await mkdir(AUTH_DIR, { recursive: true });
  const baseURL = process.env.BASE_URL?.replace(/\/$/, "");
  if (!baseURL || !/^https:\/\/metto-[a-z0-9]+-ali-outsider\.vercel\.app$/.test(baseURL)) {
    await writeFile(STATE_PATH, JSON.stringify({ cookies: [], origins: [] }));
    return;
  }
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    try {
      if (secret) {
        const response = await context.request.get(baseURL + "/", {
          headers: {
            "x-vercel-protection-bypass": secret,
            "x-vercel-set-bypass-cookie": "true",
          },
          maxRedirects: 0,
          timeout: 30_000,
        }).catch(() => null);
        if (!response) throw new Error("[auth-setup] Could not reach the preview for cookie setup");
        console.log(`[auth-setup] Preview cookie exchange HTTP ${response.status()}`);
        await response.dispose();
      }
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
      const root = await verifyPage.goto(`${baseURL}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
      if (!root?.ok() || !isExpectedPreviewUrl(verifyPage.url(), baseURL, "/")) {
        throw new Error(
          `[auth-setup] Preview root returned HTTP ${root?.status()} on ${new URL(verifyPage.url()).origin}. ` +
            (secret ? "Verify VERCEL_AUTOMATION_BYPASS_SECRET for ali-outsider/metto." : "No automation secret was supplied."),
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
