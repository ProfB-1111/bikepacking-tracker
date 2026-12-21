// Workshop on a phone: a drag bar between the map and the list below, like the
// Planner's. Drag up for more list (editing POIs), remembered on this device.
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";

const trk = (name, pts) => `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><trkseg>${pts.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`;

for (const standalone of [false, true]) {
  test.describe(standalone ? "installed app" : "browser", () => {
    test.use({ who: "rider", standalone });
    test("drag bar: more room for the list, remembered, double-tap resets", async ({ page }, info) => {
      test.skip(info.project.name !== "phone", "phone only");
      await seedRide();
      await page.goto(SITE + "routes.html");
      await expect(page.locator("#ride-ui")).toBeVisible();
      await page.locator("#file-in").setInputFiles([{ name: "main.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(trk("Main", routeLine(40))) }]);
      await page.locator(".file", { hasText: "main" }).locator(".pick").click();
      await expect(page.locator("#wprof-box")).toBeVisible();
      const bar = page.locator("#wsplit");
      await expect(bar).toBeVisible();
      const list0 = (await page.locator(".panel").boundingBox()).height;
      const b = await bar.boundingBox();
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x, y - 400, { steps: 8 }); await page.mouse.up();
      const list1 = (await page.locator(".panel").boundingBox()).height;
      expect(list1).toBeGreaterThan(list0 + 60);
      // The map never shrinks under 150 px, the profile stays whole and nothing overlaps.
      const map = await page.locator(".map-wrap").boundingBox(), prof = await page.locator("#wprof").boundingBox(), panel = await page.locator(".panel").boundingBox();
      expect(map.height).toBeGreaterThanOrEqual(149);
      expect(prof.y + prof.height).toBeLessThanOrEqual(panel.y + 1);
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath("split-up.png") });
      // Down again: a bigger map.
      const b2 = await bar.boundingBox();
      await page.mouse.move(x, b2.y + 8); await page.mouse.down();
      await page.mouse.move(x, b2.y + 208, { steps: 8 }); await page.mouse.up();
      const list2 = (await page.locator(".panel").boundingBox()).height;
      expect(list2).toBeLessThan(list1 - 100);
      expect(list2).toBeGreaterThanOrEqual(89);
      // Remembered.
      await page.reload();
      await expect(page.locator("#ride-ui")).toBeVisible();
      await expect.poll(async () => Math.abs((await page.locator(".panel").boundingBox()).height - list2)).toBeLessThan(40);
      // Full screen hides the bar.
      await page.locator("#btn-full").click();
      await expect(bar).toBeHidden();
      await page.locator("#btn-full").click();
      await bar.dblclick();
      expect(await page.evaluate(() => localStorage.getItem("workshop.split"))).toBeNull();
    });
  });
}

test("computer: no drag bar", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "computer only");
  await seedRide();
  await page.goto(SITE + "routes.html");
  await expect(page.locator(".panel")).toBeVisible();
  await expect(page.locator("#wsplit")).toBeHidden();
});

test.describe("POI type", () => {
test.use({ who: "rider" });
test("changing a POI's type keeps the list where it was", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await seedRide();
  await page.goto(SITE + "routes.html");
  await expect(page.locator("#ride-ui")).toBeVisible();
  const pts = routeLine(40);
  const wpts = [5, 10, 15, 20, 25, 30, 35].map((i, n) => `<wpt lat="${pts[i][1]}" lon="${pts[i][0]}"><name>Stop ${n + 1}</name><sym>Drinking Water</sym></wpt>`).join("");
  const gpx = trk("Main", pts).replace("<trk>", wpts + "<trk>");
  await page.locator("#file-in").setInputFiles([{ name: "main.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) }]);
  await page.locator(".fnotes summary").first().click();
  await expect(page.locator(".poi .pt", { hasText: "Stop 7" })).toBeVisible();
  const last = page.locator(".poi .pt", { hasText: "Stop 7" });
  await last.scrollIntoViewIfNeeded();
  await last.click();
  const ks = page.locator(".poi-edit select:has(option[value=\"camp\"])");
  await ks.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => [document.querySelector(".panel").scrollTop, document.scrollingElement.scrollTop]);
  expect(before[0] + before[1]).toBeGreaterThan(50); // the list really is scrolled down
  const y0 = (await ks.boundingBox()).y;
  await ks.evaluate((el) => { el.dataset.mark = "1"; });
  await ks.selectOption("camp");
  // Updated where it is: the same box, not rebuilt (a rebuild made a phone jump to the top).
  expect(await page.locator('.poi-edit select[data-mark="1"]').count()).toBe(1);
  await expect(page.locator(".poi.open .pk")).toHaveText("C");
  await expect(page.locator(".poi-edit select:has(option[value=\"camp\"])")).toHaveValue("camp");
  const y1 = (await page.locator(".poi-edit select:has(option[value=\"camp\"])").boundingBox()).y;
  expect(Math.abs(y1 - y0)).toBeLessThan(4);
});
});
