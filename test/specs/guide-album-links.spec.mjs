// Base Camp links to the photo album guide: Tools and settings, and the ? on Photo folder.
import { test, expect, SITE, REPO } from "../lib/site.mjs";
import fs from "node:fs";
import path from "node:path";
import { seedRide } from "../lib/seed.mjs";
// With the How to page, Tools and settings links there instead (how-to.spec.mjs).
const HOW_TO = fs.existsSync(path.join(REPO, "site/guide/how-to.html"));
test.use({ who: "rider" });
test("Base Camp links to the photo album guide", async ({ page }, info) => {
  const ride = await seedRide();
  await page.goto(SITE + "admin.html");
  const tool = page.locator('.tool-list a[href="guide/album.html"]');
  await expect(tool).toHaveCount(HOW_TO ? 0 : 1);
  if (!HOW_TO) await expect(tool).toContainText("Set up a photo album");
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
