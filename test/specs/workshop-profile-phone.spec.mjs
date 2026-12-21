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
