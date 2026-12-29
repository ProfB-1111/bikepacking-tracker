// Workshop on a phone: hide the elevation profile; full-screen map with an
// A–B dashboard; long press on the map adds a POI; long press on a POI offers
// Move or Edit (name and file, in a small panel in full screen).
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";

test.use({ who: "rider", standalone: true });

const trk = (name, pts, wpt = "") => `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">${wpt}<trk><name>${name}</name><trkseg>${pts.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`;

async function open(page) {
  await seedRide();
  await page.goto(SITE + "routes.html");
  await expect(page.locator("#ride-ui")).toBeVisible();
  const pts = routeLine(40);
  const [wlon, wlat] = pts[30];
  const wpt = `<wpt lat="${wlat}" lon="${wlon}"><name>Water stop</name><sym>Drinking Water</sym></wpt>`;
  await page.locator("#file-in").setInputFiles([
    { name: "main.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(trk("Main", pts, wpt)) },
    { name: "spur.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(trk("Spur", routeLine(10, [-72.5, 44.0]))) },
  ]);
  await expect(page.locator("#files")).toContainText("spur");
  // The map moves to the ride's main route once that has loaded: measure after.
  await page.waitForLoadState("networkidle");
}
const pick = (page, name) => page.locator(".file", { hasText: name }).locator(".pick").click();

// A point a share of the way along the longest line on the map, in page pixels.
const along = (page, share) => page.evaluate((share) => {
  const paths = [...document.querySelectorAll("#map path.leaflet-interactive")];
  // the selected file's line is drawn widest
  const p = paths.sort((a, b) => (+b.getAttribute("stroke-width") - +a.getAttribute("stroke-width")) || (b.getTotalLength() - a.getTotalLength()))[0];
  const pt = p.getPointAtLength(p.getTotalLength() * share), m = p.getScreenCTM();
  return { x: pt.x * m.a + m.e, y: pt.y * m.d + m.f };
}, share);

async function hold(page, at, ms = 900) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("hide and show the elevation profile; remembered", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  await pick(page, "main");
  await expect(page.locator("#wprof-box")).toBeVisible();
  const mapH = (await page.locator(".map-wrap").boundingBox()).height;
  await page.locator("#btn-wprof-min").click();
  await expect(page.locator("#wprof-box")).toBeHidden();
  expect((await page.locator("#wprof").boundingBox()).height).toBeLessThan(40);
  expect((await page.locator(".map-wrap").boundingBox()).height).toBeGreaterThan(mapH + 80);
  await page.screenshot({ path: info.outputPath("profile-hidden.png") });
  await page.reload();
  await pick(page, "main");
  await expect(page.locator("#wprof")).toBeVisible();
  await expect(page.locator("#wprof-box")).toBeHidden();
  await page.locator("#btn-wprof-min").click();
  await expect(page.locator("#wprof-box")).toBeVisible();
  await expect(page.locator("#wprof-box svg")).toBeVisible();
});

test("full screen: A–B dashboard", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  await page.locator("#btn-full").click();
  const dash = page.locator("#fs-dash");
  await expect(dash).toBeVisible();
  await expect(dash).toContainText("Tap a route to edit it");
  await expect(page.locator("#fs-dash button:visible")).toHaveCount(0);
  await page.locator("#btn-full").click();
  await pick(page, "main");
  await page.locator("#btn-full").click();
  await page.waitForTimeout(500); // the map settles at its new size
  await expect(dash).toContainText("Tap the route to place A, or A and B, to edit it");
  // No A yet: no buttons at all.
  await expect(page.locator("#fs-dash button:visible")).toHaveCount(0);
  const a = await along(page, 0.3), b = await along(page, 0.6);
  await page.mouse.click(a.x, a.y);
  await expect(dash).toContainText("Tap the line again for B");
  await expect(page.locator("#fs-clear")).toBeEnabled();
  await page.mouse.click(b.x, b.y);
  await expect(dash).toContainText("A–B:");
  await expect(page.locator("#fs-del-ab")).toBeEnabled();
  await page.screenshot({ path: info.outputPath("dash-ab.png") });
  await page.locator("#fs-del-ab").click();
  await expect(page.locator("#toast")).toContainText("Deleted A–B");
  await expect(page.locator("body")).toHaveClass(/map-full/);
  // A and B are gone after the edit, but Undo stays to undo it.
  await expect(page.locator("#fs-dash button:visible")).toHaveCount(1);
  await expect(page.locator("#fs-undo")).toBeEnabled();
  await page.locator("#fs-undo").click();
  await expect(page.locator("#fs-dash button:visible")).toHaveCount(0);
  await page.mouse.click(a.x, a.y);
  await page.locator("#fs-reverse").click();
  await expect(page.locator("#toast")).toContainText("Direction reversed");
  await page.mouse.click(a.x, a.y);
  await page.locator("#fs-clear").click();
  await expect(dash).toContainText("Tap the route to place A");
  // Not shown outside full screen.
  await page.locator("#btn-full").click();
  await expect(dash).toBeHidden();
});

test("full screen: long press on the map adds a POI, named in a small panel", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  await pick(page, "main");
  await page.locator("#btn-full").click();
  const box = await page.locator("#map").boundingBox();
  const spot = { x: box.x + box.width / 2, y: box.y + box.height / 2 + 60 };
  await hold(page, spot);
  const panel = page.locator("#fs-poi");
  await expect(panel).toBeVisible();
  await expect(page.locator("#fs-dash")).toBeHidden();
  await expect(page.locator("#fs-poi-file")).toHaveValue(await page.locator("#fs-poi-file option", { hasText: "main" }).getAttribute("value"));
  await page.locator("#fs-poi-name").fill("Camp spot");
  await page.locator("#fs-poi-file").selectOption({ label: "spur.gpx" });
  await page.screenshot({ path: info.outputPath("poi-panel.png") });
  await page.locator("#fs-poi-done").click();
  await expect(panel).toBeHidden();
  await expect(page.locator("#toast")).toContainText('Saved "Camp spot"');
  await expect(page.locator("#fs-dash")).toBeVisible();
  expect(await page.locator('#map .leaflet-marker-icon[title="Camp spot"]').count()).toBe(1);
  // Only one POI from the hold, and it now belongs to spur.gpx.
  await page.locator("#btn-full").click();
  await expect(page.locator(".fnotes", { hasText: "POIs · 1" })).toHaveCount(2);
});

test("long press on a POI: Edit (full screen: name and file panel)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  await page.locator("#btn-full").click();
  await page.waitForTimeout(500); // the map recentres after going full screen: measure the pin after
  const pin = page.locator('#map .leaflet-marker-icon[title="Water stop"]');
  const b = await pin.boundingBox();
  await hold(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const bar = page.locator("#poi-move");
  await expect(bar).toContainText('"Water stop": move, edit or delete?');
  await expect(page.locator("#fs-poi")).toBeHidden(); // no new POI from the same hold
  await page.screenshot({ path: info.outputPath("poi-hold-bar.png") });
  await bar.getByRole("button", { name: "Edit" }).click();
  await expect(page.locator("#fs-poi")).toBeVisible();
  await expect(page.locator("#fs-poi-name")).toHaveValue("Water stop");
  await page.locator("#fs-poi-name").fill("Water tap");
  await page.locator("#fs-poi-name").press("Enter");
  await expect(page.locator("#fs-poi")).toBeHidden();
  await expect(pin).toHaveCount(0);
  await expect(page.locator('#map .leaflet-marker-icon[title="Water tap"]')).toHaveCount(1);
  // Outside full screen, Edit opens the POI's card in the list.
  await page.locator("#btn-full").click();
  const pin2 = page.locator('#map .leaflet-marker-icon[title="Water tap"]');
  await pin2.scrollIntoViewIfNeeded();
  const c = await pin2.boundingBox();
  await hold(page, { x: c.x + c.width / 2, y: c.y + c.height / 2 });
  await bar.getByRole("button", { name: "Edit" }).click();
  await expect(page.locator(".poi.open .poi-title")).toHaveValue("Water tap");
});

test("not full screen: long press on the map adds a POI", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  const box = await page.locator("#map").boundingBox();
  await hold(page, { x: box.x + 60, y: box.y + box.height / 2 });
  await expect(page.locator("#toast")).toContainText("POI added");
  await expect(page.locator(".poi.open .poi-title")).toBeVisible();
  await expect(page.locator(".poi")).toHaveCount(2);
});

test("long press on a POI: Delete, with Undo", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  await page.locator("#btn-full").click();
  await page.waitForTimeout(500);
  const pin = page.locator('#map .leaflet-marker-icon[title="Water stop"]');
  const b = await pin.boundingBox();
  await hold(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const bar = page.locator("#poi-move");
  await expect(bar).toContainText('"Water stop": move, edit or delete?');
  await page.screenshot({ path: info.outputPath("poi-hold-delete.png") });
  await bar.getByRole("button", { name: "Delete" }).click();
  await expect(bar).toBeHidden();
  await expect(pin).toHaveCount(0);
  await expect(page.locator("#toast")).toContainText('Deleted "Water stop"');
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(pin).toHaveCount(1);
});

test("two quick taps on the line (A then B) don't zoom the map", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  await pick(page, "main");
  await page.locator("#btn-full").click();
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => document.querySelector("#map path.leaflet-interactive").getTotalLength());
  const a = await along(page, 0.3);
  await page.mouse.dblclick(a.x, a.y);
  await page.mouse.dblclick(a.x + 40, a.y + 60); // and just off the line
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => document.querySelector("#map path.leaflet-interactive").getTotalLength());
  expect(Math.abs(after - before)).toBeLessThan(1);
  expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
});

test("full screen leaves the page's own zoom settings alone", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  const vp = () => page.locator('meta[name="viewport"]').getAttribute("content");
  const normal = await vp();
  // The page never goes below 100%: on Android that stops the full-screen map
  // box growing past the screen edges. Zooming in stays allowed.
  expect(normal).toContain("minimum-scale=1");
  expect(normal).not.toContain("user-scalable=no");
  expect(normal).not.toContain("maximum-scale");
  await page.locator("#btn-full").click();
  expect(await vp()).toBe(normal);
});

test("full screen: a place card's name can be pressed, selected and copied", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  await pick(page, "main");
  await page.locator("#btn-full").click();
  // A stand-in for Google's place card (tap a shop or park on the map).
  const at = await page.evaluate(() => {
    const c = document.createElement("div");
    c.className = "gm-style-iw-c";
    c.style.cssText = "position:absolute;left:40px;top:120px;width:220px;padding:12px;background:#fff;z-index:900";
    c.innerHTML = "<b id='card-name'>Queenstown TOP 10 Holiday Park</b>";
    document.querySelector("#map").appendChild(c);
    const r = c.getBoundingClientRect();
    return { x: r.x + 40, y: r.y + 18 };
  });
  const css = await page.locator("#card-name").evaluate((n) => [getComputedStyle(n).touchAction, getComputedStyle(n).userSelect]);
  expect(css).toEqual(["auto", "text"]);
  // The phone's Copy menu comes through a contextmenu event: nothing may cancel it.
  const cancelled = await page.locator("#card-name").evaluate((n) => {
    const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    n.dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect(cancelled).toBe(false);
  // A long press there selects text; it doesn't add a POI.
  await hold(page, at);
  await page.waitForTimeout(300);
  await expect(page.locator("#fs-poi")).toBeHidden();
  await expect(page.locator("#fs-dash")).toBeVisible();
});

test("full screen: A's tools while only A is placed, A–B's once B is; same size", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page);
  await pick(page, "main");
  await page.locator("#btn-full").click();
  await page.waitForTimeout(500);
  const dash = page.locator("#fs-dash");
  const size = async () => { const b = await dash.boundingBox(); return [Math.round(b.width), Math.round(b.height)]; };
  await expect(page.locator("#fs-dash button:visible")).toHaveCount(0);
  const a = await along(page, 0.3), b = await along(page, 0.6);
  await page.mouse.click(a.x, a.y);
  await expect(dash).toContainText("Tap the line again for B");
  for (const id of ["#fs-del-before", "#fs-del-after", "#fs-split-a"]) await expect(page.locator(id)).toBeVisible();
  await expect(page.locator("#fs-del-ab")).toBeHidden();
  const s0 = await size();
  // Everything fits inside the box, inside the screen.
  const db = await dash.boundingBox(), vw = page.viewportSize().width;
  expect(db.x).toBeGreaterThanOrEqual(0); expect(db.x + db.width).toBeLessThanOrEqual(vw);
  for (const btn of await page.locator("#fs-dash .fs-row button:visible").all()) { const r = await btn.boundingBox(); expect(r.x).toBeGreaterThanOrEqual(db.x); expect(r.x + r.width).toBeLessThanOrEqual(db.x + db.width + 0.5); }
  await page.screenshot({ path: info.outputPath("dash-a.png") });
  await page.mouse.click(b.x, b.y);
  await expect(dash).toContainText("A–B:");
  await expect(page.locator("#fs-del-ab")).toBeVisible();
  await expect(page.locator("#fs-del-before")).toBeHidden();
  expect(await size()).toEqual(s0);
  // Back to A only, then Split at A: two parts, then Undo.
  await page.locator("#fs-clear").click();
  await page.mouse.click(a.x, a.y);
  await page.locator("#fs-split-a").click();
  await expect(page.locator("#toast")).toContainText("Split into two parts at A");
  await expect(page.locator("body")).toHaveClass(/map-full/);
  await page.locator("#fs-undo").click();
  await page.mouse.click(a.x, a.y);
  await page.locator("#fs-del-before").click();
  await expect(page.locator("#toast")).toContainText("Deleted everything before A");
});
