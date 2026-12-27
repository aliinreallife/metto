import { expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { haversineKm } from "../../lib/geo";
import type { Lang } from "../../lib/i18n";
import { mockWalkingApi } from "./walking";

export const NOW = new Date("2026-09-07T10:00:00+03:30").getTime();
export const mapUrl = (offset = 0) => `/map?from=chitgar&to=chitgar&op=${(35.7265 + offset).toFixed(5)},51.24270,Origin&dp=${(35.7300 + offset).toFixed(5)},51.24900,Destination`;

export async function accessible(page: Page, selector?: string) {
  const builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]);
  if (selector) builder.include(selector);
  const results = await builder.analyze();
  expect(results.violations.filter((v) => ["moderate", "serious", "critical"].includes(v.impact ?? ""))
    .map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

export async function prepare(page: Page, lang: Lang = "en") {
  await page.clock.setFixedTime(new Date(NOW));
  await page.addInitScript((language) => {
    localStorage.setItem("lang", language);
    localStorage.setItem("metto.mapSaveNoticeSeen", "1");
  }, lang);
}

export async function streetFixture(page: Page) {
  const calls: string[] = [];
  await mockWalkingApi(page, (url: string) => {
    calls.push(url);
    const params = new URL(url).searchParams;
    const a = { lat: Number(params.get("fromLat")), lng: Number(params.get("fromLng")) };
    const b = { lat: Number(params.get("toLat")), lng: Number(params.get("toLng")) };
    const distanceMeters = Math.max(1000, Math.ceil(haversineKm(a.lat, a.lng, b.lat, b.lng) * 1100));
    return { body: {
      requestKey: `${a.lat.toFixed(5)},${a.lng.toFixed(5)}>${b.lat.toFixed(5)},${b.lng.toFixed(5)}`,
      coordinates: [[a.lng, a.lat], [a.lng, a.lat + 0.001], [b.lng, a.lat + 0.001], [b.lng, b.lat]],
      distanceMeters, durationSeconds: distanceMeters / (5000 / 3600), savedAt: NOW,
    } };
  });
  return calls;
}

export async function preparedOffline(page: Page) {
  const status = page.getByTestId("offline-status");
  await expect.poll(() => status.getAttribute("data-phase"), { timeout: 60_000 }).toMatch(/^(ready|offline-ready)$/);
}
