// Workshop downloads: phones are asked where to save; computers go straight
// to the folder picker; browsers without one go straight to Downloads.
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";

test.use({ who: "rider", standalone: true });
const gpx = (name, pts) => ({ name: `${name}.gpx`, mimeType: "application/gpx+xml", buffer: Buffer.from(`<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><trkseg>${pts.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`) });

// Stands in for the phone's folder screen: window.__pick is "ok" or "back".
async function open(page, { picker = true } = {}) {
  await page.addInitScript((has) => {
    window.__opened = 0;
    window.__saved = [];
    if (!has) { delete window.showDirectoryPicker; return; }
    window.showDirectoryPicker = async () => {
      window.__opened += 1;
      if (!navigator.userActivation.isActive) throw new DOMException("no tap", "SecurityError");
      if (window.__pick === "back") throw new DOMException("backed out", "AbortError");
      return {
        name: "GPX",
        getFileHandle: async (name, o) => {
          if (!o?.create) throw new DOMException("new", "NotFoundError");
          return { createWritable: async () => ({ write: async () => { window.__saved.push(name); }, close: async () => {} }) };
        },
      };
    };
  }, picker);
  const ride = await seedRide({ name: "Big Ride", pings: false });
  await page.goto(SITE + `routes.html?ride=${ride.id}`);
  await expect(page.locator("#send-ride")).toHaveValue(ride.id);
  await page.locator("#file-in").setInputFiles([gpx("loop", routeLine())]);
  await expect(page.locator(".file")).toHaveCount(1);
}

test("phone: Downloads folder saves without the folder screen", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page);
  await expect(page.locator("#folder-info")).toContainText("you'll be asked");
  await page.locator("#btn-export-sel").click();
  await expect(page.locator("#where-dlg")).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#where-downloads").click()]);
  expect(dl.suggestedFilename()).toBe("loop_trk.gpx");
  expect(await page.evaluate(() => window.__opened)).toBe(0);
  await expect(page.locator("#where-dlg")).toBeHidden();
});

test("phone: Pick a folder; backing out returns to the question; Cancel saves nothing", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page);
  let downloads = 0;
  page.on("download", () => { downloads += 1; });
  await page.evaluate(() => { window.__pick = "back"; });
  await page.locator("#btn-export-sel").click();
  await page.locator("#where-pick").click();
  await expect.poll(() => page.evaluate(() => window.__opened)).toBe(1);
  await expect(page.locator("#where-pick")).toBeEnabled();
  await expect(page.locator("#where-dlg")).toBeVisible();
  await page.locator("#where-cancel").click();
  await expect(page.locator("#where-dlg")).toBeHidden();
  expect(await page.evaluate(() => window.__saved)).toEqual([]);

  await page.evaluate(() => { window.__pick = "ok"; });
  await page.locator("#btn-export-sel").click();
  await page.locator("#where-pick").click();
  await expect.poll(() => page.evaluate(() => window.__saved)).toEqual(["loop_trk.gpx"]);
  await expect(page.locator("#where-dlg")).toBeHidden();
  expect(downloads).toBe(0);
});

test("computer: straight to the folder picker, no question", async ({ page, isMobile }) => {
  test.skip(isMobile);
  await open(page);
  await page.locator("#btn-export-sel").click();
  await expect.poll(() => page.evaluate(() => window.__saved)).toEqual(["loop_trk.gpx"]);
  await expect(page.locator("#where-dlg")).toBeHidden();
});

test("no folder picker (iPhone): straight to Downloads, no question", async ({ page }) => {
  await open(page, { picker: false });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#btn-export-sel").click()]);
  expect(dl.suggestedFilename()).toBe("loop_trk.gpx");
  await expect(page.locator("#where-dlg")).toBeHidden();
});
