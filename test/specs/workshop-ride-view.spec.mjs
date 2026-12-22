// Workshop: the map opens on the picked ride's main route, however short.
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { seedRide, routeLine, geo } from "../lib/seed.mjs";

test.use({ who: "rider", standalone: true });
const gpx = (name, pts) => ({ name: `${name}.gpx`, mimeType: "application/gpx+xml", buffer: Buffer.from(`<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><trkseg>${pts.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`) });
const view = (page) => page.evaluate(() => {
  const m = window.__workshop?.map;
  if (!m) return {}; // still loading: polled again
  const has = (lng, lat) => m.getBounds().contains({ lat, lng });
  return { zoom: m.getZoom(), big: has(-72.5, 44.28), short: has(-71.0, 42.0) };
});
const onShort = (page) => expect.poll(async () => { const v = await view(page); return v.short && !v.big && v.zoom >= 13; }).toBe(true);

test("opens on the picked ride's main route, not the previous ride's files", async ({ page }) => {
  const big = await seedRide({ name: "Big Ride", pings: false });
  const short = await seedRide({ name: "SystemsTest", kind: "planned" });
  // About 300 m long; its alternate is far away and mustn't widen the view.
  await mock.admin("PUT", `/admin/rides/${short.id}/routes/main?name=Main&role=main&file=main.gpx`, geo(routeLine(8, [-71.0, 42.0], [0.0005, 0.0002])));

  await page.goto(SITE + `routes.html?ride=${big.id}`);
  await expect(page.locator("#send-ride")).toHaveValue(big.id);
  await page.locator("#file-in").setInputFiles([gpx("big", routeLine())]);
  await expect(page.locator(".file")).toHaveCount(1);
  // On no ride: shows with every ride, like files from before rides had files.
  await page.evaluate(() => { delete window.__workshop.files[0].ride; });

  // Picking the ride moves the map to it, and back.
  await page.locator("#send-ride").selectOption(short.id);
  await onShort(page);
  await page.locator("#send-ride").selectOption(big.id);
  await expect.poll(async () => (await view(page)).big).toBe(true);
  await page.locator("#send-ride").selectOption(short.id);
  await onShort(page);

  // Opening the Workshop again: the ride picked last.
  await page.goto(SITE + "routes.html");
  await expect(page.locator("#send-ride")).toHaveValue(short.id);
  await onShort(page);
});

test("a ride with no routes sent yet: opens on its own files", async ({ page }) => {
  const big = await seedRide({ name: "Big Ride", pings: false });
  const bare = await mock.admin("POST", "/admin/rides", { name: "Bare" });
  await page.goto(SITE + `routes.html?ride=${big.id}`);
  await expect(page.locator("#send-ride")).toHaveValue(big.id);
  await page.locator("#file-in").setInputFiles([gpx("big", routeLine())]);
  await expect(page.locator(".file")).toHaveCount(1);
  await page.locator("#send-ride").selectOption(bare.id);
  await expect(page.locator(".file")).toHaveCount(0);
  await page.locator("#file-in").setInputFiles([gpx("short", routeLine(8, [-71.0, 42.0], [0.0005, 0.0002]))]);
  await expect(page.locator(".file")).toHaveCount(1);
  await page.goto(SITE + "routes.html");
  await expect(page.locator("#send-ride")).toHaveValue(bare.id);
  await onShort(page);
});
