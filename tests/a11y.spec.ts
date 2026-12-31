import { CONNECTIVITY_LAST_ONLINE_KEY } from "../lib/offline/connectivity-store";
import { expect } from "@playwright/test";
import { networkSafeTest as test } from "./helpers/walking";
import AxeBuilder from "@axe-core/playwright";

// Accessibility gate for the route-search flow.
// - Axe scans on /route, /stations, /nearby, /map — fails on
//   moderate/serious/critical impacts (minor only is reported, not fatal).
//   Palette contrast was tuned (#43) so the moderate gate holds.
// - Keyboard flow for the From/To comboboxes: labels associated,
//   listbox/option semantics, Escape restores focus.

const ROUTES = ["/route", "/stations", "/nearby", "/map"] as const;

async function waitForAppReady(page: import("@playwright/test").Page, route: string) {
  // Readiness markers instead of fixed sleeps or networkidle (background SW
  // precaching can delay networkidle without reflecting UI readiness).
  await page.goto(route, { waitUntil: "domcontentloaded" });
  const main = page.locator("main#main-content, main").first();
  await expect(main).toBeAttached({ timeout: 15_000 });
  await expect(page.locator("header").first()).toBeVisible({ timeout: 15_000 });
  // Footer is mobile-only (md:hidden) — assert attachment, not visibility,
  // so the gate works on both mobile and desktop viewports.
  await expect(page.locator("footer.fixed.bottom-0").first()).toBeAttached({ timeout: 15_000 });
  if (route === "/route") {
    await expect(page.locator("#origin-combobox")).toBeVisible({ timeout: 15_000 });
  } else if (route === "/stations") {
    await expect(
      page.getByRole("textbox", { name: /جستجوی ایستگاه|Search stations/ }),
    ).toBeVisible({ timeout: 15_000 });
  } else if (route === "/nearby") {
    await expect(
      page.getByRole("main").locator('button[aria-haspopup="listbox"]').first(),
    ).toBeVisible({ timeout: 15_000 });
  } else if (route === "/map") {
    // Map vectors hydrate lazily — wait for canvas or Leaflet container.
    await expect(page.locator(".leaflet-container, canvas").first()).toBeVisible({
      timeout: 15_000,
    });
  }
}

for (const route of ROUTES) {
  test(`axe: ${route} has no moderate+ violations`, async ({ page }) => {
    await waitForAppReady(page, route);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();

    const blocking = results.violations.filter(
      (v) => v.impact === "moderate" || v.impact === "serious" || v.impact === "critical",
    );

    // Attach full report for debugging even on pass.
    await test.info().attach(`axe-${route.replace("/", "root")}`, {
      body: JSON.stringify(
        results.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.length,
          description: v.description,
        })),
        null,
        2,
      ),
      contentType: "application/json",
    });

    expect(
      blocking.map((v) => `${v.id} (${v.impact}): ${v.help}`),
    ).toEqual([]);
  });
}

test.describe("landmarks", () => {
  for (const route of ROUTES) {
    test(`${route} exposes exactly one main landmark`, async ({ page }) => {
      await waitForAppReady(page, route);

      // Exactly one <main>: page content (fixes "page contains exactly
      // one main landmark region") and every route's primary content
      // lives inside it (fixes "visible content within landmarks").
      await expect(page.locator("main")).toHaveCount(1);
      await expect(page.locator("main#main-content")).toHaveCount(1);
      // Skip link targets the main landmark (#43 Phase 2).
      await expect(page.locator('a[href="#main-content"]')).toBeAttached();
      // Mobile bottom-bar wrapper is a site <footer> (contentinfo), so
      // the credits links above the tab bar are inside a landmark too.
      await expect(page.locator("footer.fixed.bottom-0")).toHaveCount(1);
    });
  }

  test("/route main contains the route search form", async ({ page }) => {
    await page.goto("/route", { waitUntil: "domcontentloaded" });
    const main = page.locator("main");
    await expect(main.locator("#origin-combobox")).toBeVisible();
    await expect(main.locator("#dest-combobox")).toBeVisible();
  });
});

test.describe("route search keyboard flow", () => {
  test("From/To labels associated, combobox semantics, Escape restores focus", async ({
    page,
  }) => {
    await waitForAppReady(page, "/route");

    const originLabel = page.getByText("مبدأ", { exact: true }).first();
    const destLabel = page.getByText("مقصد", { exact: true }).first();
    await expect(originLabel).toBeVisible();
    await expect(destLabel).toBeVisible();

    // Labels point at the combobox triggers.
    await expect(originLabel).toHaveAttribute("for", "origin-combobox");
    await expect(destLabel).toHaveAttribute("for", "dest-combobox");

    const originTrigger = page.locator("#origin-combobox");
    const destTrigger = page.locator("#dest-combobox");
    await expect(originTrigger).toHaveAttribute("aria-haspopup", "listbox");
    await expect(destTrigger).toHaveAttribute("aria-haspopup", "listbox");
    // Single controlling combobox (#43): only the filter input claims
    // aria-controls; the trigger exposes popup semantics via
    // aria-haspopup + aria-expanded alone.
    await expect(originTrigger).not.toHaveAttribute("aria-controls", /./);
    await expect(destTrigger).not.toHaveAttribute("aria-controls", /./);

    // Closed initially.
    await expect(originTrigger).toHaveAttribute("aria-expanded", "false");

    // Open via keyboard and check combobox pattern.
    await originTrigger.focus();
    await page.keyboard.press("Enter");
    await expect(originTrigger).toHaveAttribute("aria-expanded", "true");

    const searchInput = page.locator("#origin-combobox-input");
    const listboxId = await searchInput.getAttribute("aria-controls");
    expect(listboxId).toBeTruthy();
    const listbox = page.locator(`#${listboxId}`);
    await expect(listbox).toHaveAttribute("role", "listbox");

    await expect(searchInput).toHaveAttribute("role", "combobox");
    await expect(searchInput).toHaveAttribute("aria-controls", listboxId!);
    await expect(searchInput).toBeFocused();
    // Orphan inputId fix (#43): sr-only <label> points at the filter input.
    const inputId = await searchInput.getAttribute("id");
    expect(inputId).toBeTruthy();
    await expect(page.locator(`label[for="${inputId}"]`)).toBeAttached();

    // Type to filter; options expose role=option with selection state.
    await searchInput.fill("تجریش");
    const firstOption = listbox.getByRole("option").first();
    await expect(firstOption).toBeVisible({ timeout: 10_000 });
    await expect(firstOption).toHaveAttribute("aria-selected", "false");
    // Options use the li[role=option] pattern (#43): not in the Tab order,
    // navigated via Arrow keys with aria-activedescendant.
    await expect(firstOption).toHaveJSProperty("tagName", "LI");
    await expect(firstOption).not.toHaveAttribute("tabindex", "0");

    // Arrow-key navigation moves aria-activedescendant without moving focus (#43).
    await page.keyboard.press("ArrowDown");
    const activeId = await searchInput.getAttribute("aria-activedescendant");
    expect(activeId).toBeTruthy();
    const activeOption = page.locator(`#${activeId}`);
    await expect(activeOption).toHaveAttribute("role", "option");
    await expect(searchInput).toBeFocused();
    // Enter selects the active descendant and restores focus to the trigger.
    await page.keyboard.press("Enter");
    await expect(originTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(originTrigger).toBeFocused();
    await expect(originTrigger).not.toBeEmpty();

    // Polite live region announces results with localized digits.
    await originTrigger.click();
    await searchInput.fill("تجریش");
    const status = page.locator("#origin-combobox-status");
    await expect(status).toHaveAttribute("aria-live", "polite");
    await expect(status).toContainText("ایستگاه", { timeout: 10_000 });
    // FA locale uses Persian digits (closes #43 live-count item).
    await expect(status).toContainText(/[۰۱۲۳۴۵۶۷۸۹]/, { timeout: 10_000 });

    // Escape closes and restores focus to the trigger.
    await page.keyboard.press("Escape");
    await expect(originTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(originTrigger).toBeFocused();

    // Select a station via click; trigger keeps an accessible name.
    await originTrigger.click();
    await searchInput.fill("تجریش");
    await listbox.getByRole("option").first().click();
    await expect(originTrigger).not.toBeEmpty();

    // Chosen option reports aria-selected=true on reopen.
    await originTrigger.click();
    await searchInput.fill("تجریش");
    const selectedOption = listbox.getByRole("option", { selected: true });
    await expect(selectedOption.first()).toBeVisible({ timeout: 10_000 });
    await expect(selectedOption.first()).toHaveAttribute("aria-selected", "true");

    // No X/clear button in the selectors by design — selection changes
    // by picking another station.
    await expect(page.getByRole("button", { name: "پاک کردن" })).toHaveCount(0);
  });

  test("desktop tabs expose aria-current=page and skip link works", async ({ page }) => {
    await waitForAppReady(page, "/route");
    // Desktop nav (md+) marks the active tab; mobile already did.
    const desktopRouteTab = page.locator('nav.hidden a[href^="/route"]').first();
    // Only assert when the desktop nav is visible (wide viewport).
    if (await desktopRouteTab.isVisible().catch(() => false)) {
      await expect(desktopRouteTab).toHaveAttribute("aria-current", "page");
    }
    const skipLink = page.locator('a[href="#main-content"]').first();
    await expect(skipLink).toBeAttached();
    await skipLink.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();
  });

  test("timetable sheet traps focus and restores it on close", async ({ page }) => {
    await waitForAppReady(page, "/stations");
    // Timetable loading changes each card's height. Wait for that layout
    // change before clicking so a cold load cannot move the opener mid-click.
    await expect(page.getByText(/در حال بارگذاری زمان‌بندی|Loading schedule/).first()).toBeHidden({ timeout: 30_000 });
    // Open the first station's timetable sheet (FA "برنامه" / EN "Timetable").
    const sheetButton = page.getByRole("button", { name: /برنامه|Timetable/ }).first();
    await expect(sheetButton).toBeVisible({ timeout: 15_000 });
    await sheetButton.click();

    const dialog = page.getByRole("dialog").first();
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    // Focus moved inside the dialog on open.
    await expect(dialog.locator("button:not([disabled])").first()).toBeFocused({ timeout: 10_000 });

    // Tab cycles inside the dialog instead of escaping to the page behind.
    const focusedBefore: string[] = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      const label = await page.evaluate(() => {
        const el = document.activeElement;
        return el ? `${el.tagName}#${el.id || ""}.${(el as HTMLElement).className?.toString().slice(0, 40)}` : "none";
      });
      focusedBefore.push(label);
    }
    const escaped = await page.evaluate(() => !document.querySelector('[role="dialog"]')?.contains(document.activeElement));
    expect(escaped).toBe(false);

    // Escape closes and restores focus to the opener.
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden({ timeout: 10_000 });
    await expect(sheetButton).toBeFocused();
  });

  test("route warnings and departures use live regions", async ({ page }) => {
    // This check needs an operating journey, including when CI runs at night.
    await page.clock.setFixedTime(new Date("2026-09-07T10:00:00+03:30"));
    await page.goto("/route?from=tajrish&to=tehran-sadeghiyeh", {
      waitUntil: "domcontentloaded",
    });
    // Arrival stat proves the route rendered.
    await expect(page.getByText("رسیدن", { exact: true }).first()).toBeVisible({
      timeout: 30_000,
    });
    // Loading shimmer (if still present) or departures must be a live region.
    const liveStatuses = page.locator('[role="status"]');
    await expect(liveStatuses.first()).toBeAttached({ timeout: 30_000 });
  });
});

test.describe("a11y quick wins", () => {
  test("/stations search has an accessible name and filter chips toggle pressed state", async ({
    page,
  }) => {
    await waitForAppReady(page, "/stations");

    // Search input exposes its localized name (not placeholder-only).
    const search = page.getByRole("textbox", { name: /جستجوی ایستگاه/ });
    await expect(search).toBeVisible();

    // "All" chip starts pressed; picking a line flips pressed state.
    // The line and amenities filters each have an "All" chip. The first
    // one belongs to the line filter this test toggles.
    const allChip = page.getByRole("button", { name: "همه", exact: true }).first();
    await expect(allChip).toHaveAttribute("aria-pressed", "true");

    const lineChip = page.getByRole("button", { name: /خط ۱/ }).first();
    await expect(lineChip).toHaveAttribute("aria-pressed", "false");
    await lineChip.click();
    await expect(lineChip).toHaveAttribute("aria-pressed", "true");
    await expect(allChip).toHaveAttribute("aria-pressed", "false");
  });

  test("/stations timetable day selector exposes pressed state", async ({ page }) => {
    await page.goto("/stations", { waitUntil: "domcontentloaded" });
    await page.getByLabel(/جستجوی ایستگاه|Search stations/).fill("آزادگان");
    await page.getByTestId("station-card-actions").getByRole("button", { name: /^(برنامه|Timetable)$/ }).first().click();
    const satWed = page.getByRole("button", { name: /شنبه تا چهارشنبه|Sat/ });
    const thursday = page.getByRole("button", { name: /پنجشنبه|Thursday/ });
    await expect(satWed.first()).toHaveAttribute("aria-pressed");
    await thursday.first().click();
    await expect(thursday.first()).toHaveAttribute("aria-pressed", "true");
    await expect(satWed.first()).toHaveAttribute("aria-pressed", "false");
  });

  test("/nearby amenity chips expose pressed state once located", async ({
    page,
  }) => {
    await waitForAppReady(page, "/nearby");

    // Pick a station as the location so the amenity filter renders.
    const trigger = page.getByRole("main").locator('button[aria-haspopup="listbox"]').first();
    // SSR markup can be visible before the interactive picker hydrates.
    // The actual first enabled click must open it and focus the search.
    await expect(trigger).toBeEnabled();
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const searchInput = page.locator('input[role="combobox"]');
    await expect(searchInput).toBeFocused();
    await searchInput.fill("تجریش");
    const listboxId = await searchInput.getAttribute("aria-controls");
    const firstOption = page.locator(`#${listboxId}`).getByRole("option").first();
    await expect(firstOption).toBeVisible({ timeout: 10_000 });
    await firstOption.click();

    const nearestChip = page
      .getByRole("button", { name: /نزدیک‌ترین ایستگاه‌ها|Nearest stations/ })
      .first();
    await expect(nearestChip).toHaveAttribute("aria-pressed", "true");

    const wcChip = page
      .getByRole("button", { name: /سرویس بهداشتی|Restroom/ })
      .first();
    await expect(wcChip).toHaveAttribute("aria-pressed", "false");
    await wcChip.click();
    await expect(wcChip).toHaveAttribute("aria-pressed", "true");
    await expect(nearestChip).toHaveAttribute("aria-pressed", "false");
  });

  test("/map mode toggle exposes pressed state and toggles", async ({
    page,
  }) => {
    await waitForAppReady(page, "/map");

    const satellite = page.getByRole("button", { name: /ماهواره‌ای|Satellite/ });
    const minimalist = page.getByRole("button", { name: /مینیمال|Minimalist/ });
    await expect(minimalist).toHaveAttribute("aria-pressed", "true");
    await expect(satellite).toHaveAttribute("aria-pressed", "false");

    await satellite.click();
    await expect(satellite).toHaveAttribute("aria-pressed", "true");
    await expect(minimalist).toHaveAttribute("aria-pressed", "false");
  });

  test("app routes expose a skip link targeting the main content", async ({
    page,
  }) => {
    await waitForAppReady(page, "/route");

    const skip = page.getByRole("link", { name: /رفتن به محتوا|Skip to content/ });
    await expect(skip).toHaveAttribute("href", "#main-content");
    await expect(page.locator("main#main-content")).toHaveCount(1);

    // Keyboard users can reach it: focusing reveals it without layout change.
    await skip.focus();
    await expect(skip).toBeFocused();
    await skip.click();
    await expect(page.locator("main#main-content")).toBeVisible();
    await expect(page).toHaveURL(/#main-content/);
  });

  for (const route of ["/stations", "/nearby", "/map"] as const) {
    test(`${route} syncs <html> lang/dir when switching FA/EN`, async ({
      page,
    }) => {
      await waitForAppReady(page, route);

      // Default visit is Persian RTL.
      await expect.poll(async () =>
        page.evaluate(() => document.documentElement.lang),
      ).toBe("fa");
      await expect.poll(async () =>
        page.evaluate(() => document.documentElement.dir),
      ).toBe("rtl");

      // The static header can be visible before the provider has mounted.
      // A completed mount probe confirms the app is handling interactions.
      await expect.poll(() => page.evaluate(key => sessionStorage.getItem(key),
        CONNECTIVITY_LAST_ONLINE_KEY)).toBeTruthy();
      const langToggle = page.getByRole("button", {
        name: /تغییر زبان|Toggle language/,
      });
      await langToggle.click();
      await expect.poll(async () =>
        page.evaluate(() => document.documentElement.lang),
      ).toBe("en");
      await expect.poll(async () =>
        page.evaluate(() => document.documentElement.dir),
      ).toBe("ltr");

      // And back to Persian.
      await page
        .getByRole("button", { name: /تغییر زبان|Toggle language/ })
        .click();
      await expect.poll(async () =>
        page.evaluate(() => document.documentElement.lang),
      ).toBe("fa");
      await expect.poll(async () =>
        page.evaluate(() => document.documentElement.dir),
      ).toBe("rtl");
    });
  }
});

test("route polish preserves journey controls and responsive cards", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-09-07T10:00:00+03:30"));
  for (const [width, lang] of [[320, "fa"], [390, "fa"], [1440, "en"]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/route?from=ahang&to=aliabad&lang=${lang}`);
    const main = page.locator("main#main-content");
    await expect(main.locator("#origin-combobox")).toBeVisible();
    await expect(main.locator("#dest-combobox")).toBeVisible();
    await expect(main.getByTestId("route-summary-stats")).toBeVisible({ timeout: 30_000 });
    const card = main.getByTestId("route-segment-card").first();
    await expect(card).toBeVisible();
    // Keep the original solid line badge, direction tint and station diagram.
    expect(await card.evaluate(el => el.style.borderColor)).toBe("");
    expect(await main.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const toggle = main.getByTestId("travel-time-card").locator("button[aria-controls=travel-time-panel]");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(main.locator('input[name="travel-time-mode"]:checked')).toHaveCount(1);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  }
});
