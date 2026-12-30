// "Base Camp" under the gear on Studio: fits narrow phones, never over the ride's name or status.
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

test.describe("rider", () => {
  test.use({ who: "rider" });
  for (const width of [320, 360, 412, 1200]) {
    test(`Studio's gear says Base Camp at ${width} px`, async ({ page }, info) => {
      await seedRide();
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${SITE}studio.html`);
      await expect(page.locator("#ride-name")).toContainText("Green Mountain Loop");
      await expect(page.locator("#cards > *").first()).toBeVisible();
      const gear = page.locator(".gear");
      await expect(gear).toHaveText("Base Camp");
      const g = await gear.boundingBox();
      expect(g.x).toBeGreaterThanOrEqual(0);
      expect(g.x + g.width).toBeLessThanOrEqual(width);
      for (const sel of ["#ride-name", "#ride-pill", "#net", "#cards > *"]) {
        const b = await page.locator(sel).first().boundingBox();
        if (!b) continue;
        const apart = b.x + b.width <= g.x + 0.5 || g.x + g.width <= b.x + 0.5 || b.y + b.height <= g.y + 0.5 || g.y + g.height <= b.y + 0.5;
        expect(apart, `${sel} clear of the gear`).toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath("studio.png") });
      await gear.click();
      await expect(page).toHaveURL(/admin\.html/);
    });
  }
  test("the setup guide shows the gear beside Base Camp", async ({ page }, info) => {
    for (const p of ["first-ride", "one-tap", "updating", "private-map"]) {
      await page.goto(`${SITE}guide/${p}.html#update`);
      const m = await page.locator(".bc").first().evaluate((e) => { const s = getComputedStyle(e, "::before"); return [parseFloat(s.width), s.maskImage || s.webkitMaskImage]; });
      expect(m[0]).toBeGreaterThan(12);
      expect(m[1]).toContain("svg");
      await page.locator(".bc").filter({ visible: true }).first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`${p}.png`) });
    }
  });
});
