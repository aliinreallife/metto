import { describe, expect, it } from "vitest";
import { classifySwProbeResponse, isExpectedPreviewUrl } from "./preview-auth-probe";

describe("classifySwProbeResponse", () => {
  it("accepts HTTP 200 non-redirected JavaScript responses", () => {
    expect(
      classifySwProbeResponse({
        status: 200,
        type: "basic",
        contentType: "application/javascript; charset=utf-8",
        redirected: false,
      }),
    ).toEqual({ ok: true, reason: "ok" });
    expect(
      classifySwProbeResponse({
        status: 200,
        type: "basic",
        contentType: "text/javascript",
      }),
    ).toEqual({ ok: true, reason: "ok" });
  });

  it("rejects opaqueredirect, 3xx redirects, auth errors, and HTML login pages", () => {
    expect(
      classifySwProbeResponse({
        status: 0,
        type: "opaqueredirect",
        contentType: null,
      }),
    ).toEqual({ ok: false, reason: "redirected" });
    expect(
      classifySwProbeResponse({
        status: 302,
        type: "basic",
        contentType: "text/html",
      }),
    ).toEqual({ ok: false, reason: "redirect-http-302" });
    expect(
      classifySwProbeResponse({
        status: 401,
        type: "basic",
        contentType: "text/html",
      }),
    ).toEqual({ ok: false, reason: "http-401" });
    expect(
      classifySwProbeResponse({
        status: 200,
        type: "basic",
        contentType: "text/html; charset=utf-8",
      }),
    ).toEqual({ ok: false, reason: "non-js-content-type:text/html; charset=utf-8" });
    expect(
      classifySwProbeResponse({
        status: 200,
        type: "basic",
        contentType: "application/javascript",
        redirected: true,
      }),
    ).toEqual({ ok: false, reason: "redirected" });
  });
});

describe("isExpectedPreviewUrl", () => {
  const preview = "https://tehran-metro-abc123def-aliinreallifes-projects.vercel.app";

  it("matches same-origin expected path and rejects SSO redirects", () => {
    expect(isExpectedPreviewUrl(`${preview}/isfahan/map?lang=en`, preview, "/isfahan/map")).toBe(true);
    expect(isExpectedPreviewUrl("https://vercel.com/login?next=...", preview, "/isfahan/map")).toBe(false);
    expect(isExpectedPreviewUrl(`${preview}/sso-api`, preview, "/isfahan/map")).toBe(false);
    expect(isExpectedPreviewUrl("not-a-url", preview, "/isfahan/map")).toBe(false);
  });
});
