import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("installed Android header never exposes Install during a delayed lookup or tab change", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "getInstalledRelatedApps", { configurable: true, value: async () => {
      await new Promise(resolve => setTimeout(resolve, 600));
      document.documentElement.dataset.packageChecked = "yes";
      return [{ id: "ir.metto.app" }];
    } });
    new MutationObserver(() => {
      if (document.querySelector('header a[href="/#install"]')) sessionStorage.setItem("install-flash", "1");
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/route");
  await expect(page.locator("html")).toHaveAttribute("data-package-checked", "yes");
  await page.locator('footer a[href*="/stations"]').first().click();
  await expect(page).toHaveURL(/\/stations/);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-package-checked", "yes");
  expect(await page.evaluate(() => sessionStorage.getItem("install-flash"))).toBeNull();
});

test("normal browser keeps Install until installation and remembers it across documents", async ({ page }) => {
  await page.goto("/route");
  const link = page.locator('header a[href="/#install"]');
  await expect(link).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(link).toHaveCount(0);
  await page.goto("/stations");
  await expect(page.getByTestId("offline-status")).toHaveAttribute("data-phase", "ready", { timeout: 60000 });
  await expect(link).toHaveCount(0);
});
