// Workshop POI pins: on a phone they move only after press and hold, then
// "Move it". On a computer they drag straight away, as before.
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";

test.use({ who: "rider" });

async function openWithPoi(page) {
  await seedRide();
  await page.goto(SITE + "routes.html");
  await expect(page.locator("#ride-ui")).toBeVisible();
  const pts = routeLine(20);
  const [wlon, wlat] = pts[10];
  const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="${wlat}" lon="${wlon}"><name>Water stop</name><sym>Drinking Water</sym></wpt><trk><name>Test track</name><trkseg>${pts.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`;
  await page.locator("#file-in").setInputFiles({ name: "test-track.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) });
  await expect(page.locator("#files")).toContainText("test-track");
  const pin = page.locator('#map .leaflet-marker-icon[title="Water stop"]');
  await expect(pin).toBeVisible();
  await pin.scrollIntoViewIfNeeded();
  return pin;
}
const centre = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
async function drag(page, from, dx, dy) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8);
  await page.mouse.up();
}

test("phone: a brushed pin stays put; press and hold, Move it, drag", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  const pin = await openWithPoi(page);
  const start = await centre(pin);
  await expect(pin).not.toHaveClass(/leaflet-marker-draggable/);

  // A quick drag starting on the pin: the pin doesn't leave its spot on the map.
  const before = await pin.evaluate((el) => el.style.transform);
  await drag(page, start, 60, 40);
  await page.waitForTimeout(300);
  await expect(page.locator("#poi-move")).toHaveCount(0);
  // (the map may pan under the finger, but the pin keeps its place on the map)
  expect(await pin.evaluate((el) => el.style.transform)).toBe(before);

  // Press and hold: "Move?" comes up, and no new POI is added.
  const p = await centre(pin);
  const notes = await page.locator(".poi, .fnotes li, .fnotes .note").count();
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  const bar = page.locator("#poi-move");
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('"Water stop": move, edit or delete?');
  await page.screenshot({ path: info.outputPath("move-ask.png") });
  expect(await page.locator(".poi, .fnotes li, .fnotes .note").count()).toBe(notes);

  // Cancel: nothing changes.
  await bar.getByRole("button", { name: "Cancel" }).click();
  await expect(bar).toBeHidden();
  await expect(pin).not.toHaveClass(/leaflet-marker-draggable/);

  // Hold again, Move it, then drag: the pin moves, and can be undone.
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await bar.getByRole("button", { name: "Move it" }).click();
  await expect(bar).toContainText("Drag the pin to its new spot.");
  await expect(bar.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(pin).toHaveClass(/leaflet-marker-draggable/);
  await page.screenshot({ path: info.outputPath("move-drag.png") });
  const q = await centre(pin);
  await drag(page, q, 50, 30);
  await expect(page.locator("#toast")).toContainText("POI moved");
  await expect(bar).toBeHidden();
  const moved = await centre(pin);
  expect(Math.hypot(moved.x - q.x - 50, moved.y - q.y - 30)).toBeLessThan(8);
  // Locked again afterwards.
  await expect(pin).not.toHaveClass(/leaflet-marker-draggable/);
  // Undo puts it back.
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  const back = await centre(pin);
  expect(Math.hypot(back.x - q.x, back.y - q.y)).toBeLessThan(4);
});

test("phone: a real finger press and hold asks Move?", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  const pin = await openWithPoi(page);
  const p = await centre(pin);
  const cdp = await page.context().newCDPSession(page);
  const pt = [{ x: p.x, y: p.y }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt });
  await page.waitForTimeout(900);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator("#poi-move")).toBeVisible();
  await expect(page.locator("#poi-move")).toContainText('"Water stop": move, edit or delete?');
  // A short tap still opens the POI's card, as before.
  await page.locator("#poi-move").getByRole("button", { name: "Cancel" }).click();
  await pin.tap();
  await expect(page.locator("#poi-move")).toBeHidden();
  await expect(page.locator('.poi input[value="Water stop"], .poi input').first()).toBeVisible();
});

test("phone: press and hold on the map (not a pin) still adds a POI", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  const pin = await openWithPoi(page);
  const box = await page.locator("#map").boundingBox();
  const p = await centre(pin);
  const spot = { x: box.x + box.width - 70, y: p.y > box.y + box.height / 2 ? box.y + 90 : box.y + box.height - 90 };
  // Headless Chromium has no long-press menu, so send the phone's
  // long-press event by hand while the finger is down. The POI is added
  // once the finger lifts.
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 })), spot);
  await page.waitForTimeout(200);
  await expect(page.locator("#toast")).not.toContainText("POI added");
  await page.mouse.up();
  await expect(page.locator("#toast")).toContainText("POI added");
  await expect(page.locator("#poi-move")).toHaveCount(0);
});

test("computer: right-click the map still adds a POI", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "computer only");
  await openWithPoi(page);
  const box = await page.locator("#map").boundingBox();
  await page.mouse.click(box.x + box.width - 70, box.y + box.height - 90, { button: "right" });
  await expect(page.locator("#toast")).toContainText("POI added");
});

test("computer: pins still drag straight away", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "computer only");
  const pin = await openWithPoi(page);
  await expect(pin).toHaveClass(/leaflet-marker-draggable/);
  const s = await centre(pin);
  await drag(page, s, 50, 30);
  const e = await centre(pin);
  expect(Math.hypot(e.x - s.x - 50, e.y - s.y - 30)).toBeLessThan(8);
  await expect(page.locator("#poi-move")).toHaveCount(0);
});
