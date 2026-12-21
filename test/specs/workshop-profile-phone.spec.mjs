// Workshop on a phone: with a route picked, the elevation profile sits
// between the map and the file list and never spills over the list.
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";

test.use({ who: "rider" });

for (const standalone of [false, true]) test.describe(standalone ? "installed app" : "browser", () => {
test.use({ standalone });
for (const size of [{ width: 360, height: 780 }, { width: 390, height: 844 }, { width: 412, height: 915 }]) {
  test(`phone ${size.width}x${size.height}: profile doesn't cover the file list`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone only");
    await page.setViewportSize(size);
    await seedRide();
    await page.goto(SITE + "routes.html");
    await expect(page.locator("#ride-ui")).toBeVisible();
    const pts = routeLine(40);
    const seg = (a) => `<trkseg>${a.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg>`;
    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>t</name>${seg(pts.slice(0, 25))}${seg(pts.slice(25))}</trk></gpx>`;
    await page.locator("#file-in").setInputFiles({ name: "5 Greymouth to Queenstown or near Lumsden 2026-04-23.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) });
    await expect(page.locator("#files")).toContainText("Greymouth");
    await page.locator("#files .file .pick").first().click();
    await expect(page.locator("#wprof")).toBeVisible();
    await expect(page.locator("#edit")).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath(`profile-${size.width}${standalone ? "-app" : ""}.png`) });
    const prof = await page.locator("#wprof").boundingBox();
    const panel = await page.locator(".panel").boundingBox();
    const map = await page.locator(".map-wrap").boundingBox();
    expect(prof.y + prof.height).toBeLessThanOrEqual(panel.y + 1);
    expect(map.height).toBeGreaterThanOrEqual(120);
    expect(panel.height).toBeGreaterThanOrEqual(150);
  });
}
});

// mi/km sits right of "+ New POI file"; on most phones that shares a row with Add files.
for (const width of [360, 390, 412]) {
  test(`phone ${width}: mi/km is right of New POI file`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone only");
    await page.setViewportSize({ width, height: 800 });
    await page.goto(SITE + "routes.html");
    const poi = await page.locator("#btn-new-notes").boundingBox();
    const units = await page.locator(".wbar .units").boundingBox();
    const add = await page.locator(".wbar label.add").boundingBox();
    expect(Math.abs(units.y + units.height / 2 - (poi.y + poi.height / 2))).toBeLessThan(4);
    expect(units.x).toBeGreaterThan(poi.x + poi.width);
    if (width >= 390) expect(Math.abs(poi.y - add.y)).toBeLessThan(6);
  });
}

// Full-screen map button: covers the page (above the app's tab bar), and back.
for (const standalone of [false, true]) test.describe(standalone ? "installed app full" : "browser full", () => {
  test.use({ standalone });
  test("full-screen map button", async ({ page }, info) => {
    await seedRide();
    await page.goto(SITE + "routes.html");
    const pts = routeLine(40);
    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>t</name><trkseg>${pts.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`;
    await page.locator("#file-in").setInputFiles({ name: "route.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) });
    await expect(page.locator("#files")).toContainText("route");
    const btn = page.locator("#btn-full");
    await expect(btn).toBeVisible();
    const vp = page.viewportSize();
    const before = await page.locator(".map-wrap").boundingBox();
    await btn.click();
    await expect(page.locator("body")).toHaveClass(/map-full/);
    await page.waitForTimeout(800);
    const full = await page.locator(".map-wrap").boundingBox();
    expect(full.y).toBeLessThan(1);
    expect(full.width).toBeGreaterThan(vp.width - 1);
    const tabs = (await page.locator(".rs-tabs").count()) ? await page.locator(".rs-tabs").boundingBox() : null;
    const bottom = tabs ? tabs.y : vp.height;
    expect(Math.abs(full.y + full.height - bottom)).toBeLessThan(2);
    await expect(btn).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`full${standalone ? "-app" : ""}.png`) });
    await btn.click();
    await expect(page.locator("body")).not.toHaveClass(/map-full/);
    const after = await page.locator(".map-wrap").boundingBox();
    expect(Math.abs(after.height - before.height)).toBeLessThan(2);
    await btn.click();
    await page.keyboard.press("Escape");
    await expect(page.locator("body")).not.toHaveClass(/map-full/);
  });
});
