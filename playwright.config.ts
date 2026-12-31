import { defineConfig, devices } from "@playwright/test";

// Production-only offline suite. Run after a real production build:
//   pnpm build && pnpm test:e2e:offline
// (CI) or against an already-running prod server via BASE_URL.
// Uses the system Chromium when Playwright's bundled browser cannot be
// downloaded (offline/sandboxed CI): set PLAYWRIGHT_CHROMIUM_PATH.
const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
// Authentication is exchanged only at the verified preview origin.
// Never attach automation tokens to every request (including third parties).
const hosted = !!process.env.BASE_URL;
// Vercel injects a preview-only feedback overlay which can intercept actual
// app controls. Its documented E2E header disables only that overlay, not
// deployment protection. Do not add authentication or any secret here.
const verifiedPreview = /^https:\/\/metto-[a-z0-9]+-ali-outsider\.vercel\.app\/?$/.test(process.env.BASE_URL ?? "");

export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  // Serial: offline tests mutate shared server state (one spec rewrites
  // public/sw.js to simulate a release) and assert timing-sensitive SW
  // cache contents; parallelism makes both flaky.
  workers: 1,
  retries: 0,
  // Keep failures readable through GitHub's check annotations even when
  // the separate Actions log/artifact download host is unavailable.
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  // Bypass-cookie bootstrap (see tests/global-setup.ts): stamps Vercel's
  // protection-bypass cookie once per run when VERCEL_AUTOMATION_BYPASS_SECRET
  // is set, so browser-initiated requests (notably SW script fetches, which
  // carry no page-context headers) also pass Deployment Protection. Writes
  // an empty state when unset — local runs behave identically either way.
  globalSetup: "./tests/global-setup.ts",
  use: {
    baseURL: process.env.BASE_URL ?? "http://127.0.0.1:3000",
    storageState: "playwright/.auth/state.json",
    ...(verifiedPreview ? { extraHTTPHeaders: { "x-vercel-skip-toolbar": "1" } } : {}),
    // Failure forensics: a screenshot shows WHAT html arrived (SSO login
    // vs error page vs app), a trace shows WHY (console + network). Kept
    // only for failures; green runs store nothing.
    screenshot: "only-on-failure",
    trace: hosted ? "off" : "retain-on-failure",
    ...(chromiumPath
      ? { launchOptions: { executablePath: chromiumPath } }
      : {}),
  },
  projects: [
    {
      // Chromium matches the TWA runtime (Chrome/Android WebView).
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
