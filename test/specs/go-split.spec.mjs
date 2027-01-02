// Go page on a phone: a drag bar between the map and the search and routes
// below, like the Workshop's. Remembered on this device, double-tap resets.
import fs from "node:fs";
import path from "node:path";
import { test, expect, SITE, REPO } from "../lib/site.mjs";

test.skip(() => !fs.readFileSync(path.join(REPO, "site/go.html"), "utf8").includes("gsplit"), "this copy has no drag bar on Go yet");

const height = async (page, sel) => (await page.locator(sel).boundingBox()).height;
async function dragBy(page, dy) {
  const b = await page.locator("#gsplit").boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 8 }); await page.mouse.up();
}

for (const standalone of [false, true]) {
  test.describe(standalone ? "installed app" : "browser", () => {
    test.use({ standalone });
    test("drag bar: bigger map or bigger list, remembered, double-tap resets", async ({ page }, info) => {
      test.skip(info.project.name !== "phone", "phone only");
      await page.goto(SITE + "go.html");
      const bar = page.locator("#gsplit");
      await expect(bar).toBeVisible();
      const map0 = await height(page, ".mapcol");
      await page.screenshot({ path: info.outputPath("start.png") });
      // All the way up: the map stops at 150 px, and the page itself never scrolls.
      await dragBy(page, -600);
      expect(await height(page, ".mapcol")).toBeCloseTo(150, 0);
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath("up.png") });
      // All the way down: the search box still shows.
      await dragBy(page, 900);
      expect(await height(page, ".panel")).toBeCloseTo(90, 0);
      await expect(page.locator("#q")).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("down.png") });
      // Remembered.
      await dragBy(page, -150);
      const map1 = await height(page, ".mapcol");
      await page.reload();
      await expect.poll(async () => Math.abs((await height(page, ".mapcol")) - map1)).toBeLessThan(3);
      await bar.dblclick();
      await expect.poll(async () => Math.abs((await height(page, ".mapcol")) - map0)).toBeLessThan(2);
      expect(await page.evaluate(() => localStorage.getItem("go.split"))).toBeNull();
    });
  });
}

test("computer: no drag bar, a remembered size changes nothing", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "computer only");
  await page.addInitScript(() => localStorage.setItem("go.split", "0.3"));
  await page.goto(SITE + "go.html");
  await expect(page.locator(".panel")).toBeVisible();
  await expect(page.locator("#gsplit")).toBeHidden();
  const m = await page.locator(".mapcol").boundingBox(), p = await page.locator(".panel").boundingBox();
  expect(Math.abs(m.height - p.height)).toBeLessThan(2);
});
