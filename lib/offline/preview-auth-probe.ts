/**
 * Pure classification helpers for verifying browser-level access to a
 * Deployment-Protection-gated preview (especially `/sw.js`).
 *
 * A stamped CI cookie alone does not prove Chromium can fetch and register
 * `/sw.js`: cookies can fail to match host/SameSite/partition rules or still
 * hit a redirect/HTML auth gate. These helpers classify real browser probe
 * responses without ever touching or logging secret values.
 */

const JS_CONTENT_TYPE = /^(?:application|text)\/(?:java|ecma)script(?:\s*;|$)/i;

export interface SwProbeInput {
  status: number;
  type: string;
  contentType: string | null;
  redirected?: boolean;
}

export type SwProbeResult =
  | { ok: true; reason: "ok" }
  | { ok: false; reason: string };

export function classifySwProbeResponse(input: SwProbeInput): SwProbeResult {
  if (input.type === "opaqueredirect" || input.redirected) {
    return { ok: false, reason: "redirected" };
  }
  if (input.status >= 300 && input.status < 400) {
    return { ok: false, reason: `redirect-http-${input.status}` };
  }
  if (input.status !== 200) {
    return { ok: false, reason: `http-${input.status}` };
  }
  const ct = (input.contentType ?? "").trim();
  if (!JS_CONTENT_TYPE.test(ct)) {
    return { ok: false, reason: `non-js-content-type:${ct || "missing"}` };
  }
  return { ok: true, reason: "ok" };
}

/**
 * Verifies a browser navigation stayed on the expected preview origin and path
 * (e.g. did not follow a 302 to `vercel.com/login` or `/sso-api`).
 */
export function isExpectedPreviewUrl(
  actualUrl: string,
  expectedBaseUrl: string,
  expectedPathname: string,
): boolean {
  try {
    const actual = new URL(actualUrl);
    const expected = new URL(expectedBaseUrl);
    return actual.origin === expected.origin && actual.pathname === expectedPathname;
  } catch {
    return false;
  }
}
