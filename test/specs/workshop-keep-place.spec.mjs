// Workshop on a phone: the list keeps its place when it's rebuilt, and the
// full-screen POI panel has one-tap types (Camp, Lodging, Alternate, Bike shop).
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";

test.use({ who: "rider", standalone: true });
const trk = (name, pts, wpt = "") => `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">${wpt}<trk><name>${name}</name><trkseg>${pts.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`;

async function open(page, n = 1, wpt = "") {
  await seedRide();
  await page.goto(SITE + "routes.html");
  await expect(page.locator("#ride-ui")).toBeVisible();
  const files = [...Array(n)].map((_, i) => ({ name: `f${i + 1}.gpx`, mimeType: "application/gpx+xml", buffer: Buffer.from(trk(`F${i + 1}`, routeLine(20, [-72.6 + i * 0.05, 44.0]), i ? "" : wpt)) }));
  await page.locator("#file-in").setInputFiles(files);
  await expect(page.locator(".file")).toHaveCount(n);
}
const yOf = (loc) => loc.evaluate((el) => el.getBoundingClientRect().top);

test("list keeps its place: show/hide a file, open a POI card", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  const pts = routeLine(20, [-72.6, 44.0]);
  const wpt = [3, 6, 9, 12, 15].map((i, n) => `<wpt lat="${pts[i][1]}" lon="${pts[i][0]}"><name>Stop ${n + 1}</name><sym>Drinking Water</sym></wpt>`).join("");
  await open(page, 7, wpt);
  await page.waitForTimeout(800); // the page settles after loading
  const f6 = page.locator(".file", { hasText: "f6.gpx" });
  await f6.scrollIntoViewIfNeeded();
  await page.evaluate(() => { const p = document.querySelector(".panel"); p.scrollTop += 120; });
  const scrolled = await page.evaluate(() => document.querySelector(".panel").scrollTop + document.scrollingElement.scrollTop);
  expect(scrolled).toBeGreaterThan(100);
  await f6.locator('input[type="checkbox"]').hover();
  const y0 = await yOf(f6);
  await f6.locator('input[type="checkbox"]').click();
  await page.waitForTimeout(100);
  expect(Math.abs((await yOf(f6)) - y0)).toBeLessThan(3);
  await f6.locator('input[type="checkbox"]').click();
  await page.waitForTimeout(100);
  expect(Math.abs((await yOf(f6)) - y0)).toBeLessThan(3);
  // keepPlace settles for 600 ms and would undo the scripted scroll below (a finger's scroll is left alone).
  await page.waitForTimeout(800);
  // A POI card further down: open it, change its type; it stays put.
  await page.locator(".fnotes summary").first().click();
  const s4 = page.locator(".poi", { hasText: "Stop 4" });
  await s4.scrollIntoViewIfNeeded();
  await s4.locator(".pt").hover(); // Playwright may nudge it into view first
  const p0 = await yOf(s4);
  await s4.locator(".pt").click();
  await page.waitForTimeout(100);
  expect(Math.abs((await yOf(page.locator(".poi", { hasText: "Stop 4" }))) - p0)).toBeLessThan(3);
  const p1 = await yOf(page.locator(".poi", { hasText: "Stop 4" }));
  await page.locator(".poi.open select:has(option[value=\"camp\"])").selectOption("lodging");
  await page.waitForTimeout(100);
  expect(Math.abs((await yOf(page.locator(".poi", { hasText: "Stop 4" }))) - p1)).toBeLessThan(3);
  // A phone can jump a moment after a rebuild (its own list closing): the
  // list goes back to its place by itself.
  await page.locator(".poi.open .pt").evaluate((el) => el.click()); // close the card (a rebuild), no scrolling by hand
  const p2 = await yOf(page.locator(".poi", { hasText: "Stop 4" }));
  await page.evaluate(() => { document.querySelector(".panel").scrollTop = 0; });
  await page.waitForTimeout(800);
  expect(Math.abs((await yOf(page.locator(".poi", { hasText: "Stop 4" }))) - p2)).toBeLessThan(3);
});

test("full screen POI panel: one-tap types", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page, 1);
  await page.locator(".file .pick").first().click();
  await page.locator("#btn-full").click();
  await page.waitForTimeout(500);
  const box = await page.locator("#map").boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 + 60 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await page.waitForTimeout(900);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  const panel = page.locator("#fs-poi");
  await expect(panel).toBeVisible();
  const chips = page.locator("#fs-poi-kinds button");
  await expect(chips).toHaveText(["CCamp", "HLodging", "⇄Alternate", "BBike shop"]);
  // All on screen, beside Done, inside the panel.
  const pb = await panel.boundingBox(), done = await page.locator("#fs-poi-done").boundingBox();
  for (const c of await chips.all()) { const b = await c.boundingBox(); expect(b.x).toBeGreaterThanOrEqual(pb.x); expect(b.x + b.width).toBeLessThanOrEqual(done.x); }
  await page.locator("#fs-poi-name").fill("Beach point campsite");
  await chips.filter({ hasText: "Camp" }).click();
  await expect(chips.filter({ hasText: "Camp" })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: info.outputPath("fs-poi-types.png") });
  await chips.filter({ hasText: "Bike shop" }).click();
  await expect(chips.filter({ hasText: "Camp" })).toHaveAttribute("aria-pressed", "false");
  await expect(chips.filter({ hasText: "Bike shop" })).toHaveAttribute("aria-pressed", "true");
  await page.locator("#fs-poi-done").click();
  await page.locator("#btn-full").click();
  await page.locator(".fnotes summary").first().click();
  await expect(page.locator(".poi", { hasText: "Beach point campsite" }).locator(".pk")).toHaveText("B");
});
