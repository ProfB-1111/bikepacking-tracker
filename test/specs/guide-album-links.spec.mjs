// Base Camp links to the photo album guide: Tools and settings, and the ? on Photo folder.
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";
test.use({ who: "rider" });
test("Base Camp links to the photo album guide", async ({ page }, info) => {
  const ride = await seedRide();
  await page.goto(SITE + "admin.html");
  const tool = page.locator('.tool-list a[href="guide/album.html"]');
  await expect(tool).toHaveCount(1);
  await expect(tool).toContainText("Set up a photo album");
  await page.goto(SITE + `admin.html#ride=${ride.id}`);
  const lbl = page.locator('label[for="f-photos"]');
  await expect(lbl).toBeVisible();
  const q = lbl.locator(".qa-btn");
  if (info.project.name === "phone") await q.tap(); else await q.hover();
  const a = lbl.locator('.qa-pop a[href="guide/album.html"]');
  await expect(a).toBeVisible();
  await page.screenshot({ path: info.outputPath("tip.png") });
  await a.click();
  await expect(page).toHaveURL(/guide\/album\.html/);
  await expect(page.locator("h1")).toHaveText("A photo album for your ride");
});
