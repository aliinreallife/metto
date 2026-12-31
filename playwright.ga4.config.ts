import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Deliberately separate from ordinary *.spec.ts builds (which must not
// configure GA with a production ID merely to get green tests). This gate
// is required for GA4 release review and has no skip on missing/wrong ID.
export default defineConfig(base, {
  testMatch: "analytics-network.ts",
});
