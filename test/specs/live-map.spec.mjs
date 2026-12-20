// The public live map (index.html) and photo album, as followers see them.
import { test, expect, expectClean, SITE, KIT, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";
import { NORMAL_FAILS as BASE_FAILS, TRACKER_KNOWN } from "../lib/expected.mjs";
const NORMAL_FAILS = KIT ? BASE_FAILS : [...BASE_FAILS, ...TRACKER_KNOWN];

test("live ride: status, track and route drawn, elevation profile", async ({ page, log }) => {
  const ride = await seedRide({ kind: "live" });
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText(/Riding · last update \d+ min ago/);
  await expect(page.locator("#ride-select")).toContainText(`${ride.name} (live)`);
  // Route and pings drawn on the map (free maps: Leaflet SVG lines in their own panes).
  await expect.poll(() => page.locator("#map svg path").count()).toBeGreaterThan(2);
  await expect(page.locator("#profile-stats")).toContainText(/22 mi/);
  await expect(page.locator("#weather-pill")).toContainText("°");
  expectClean(log, { allowFailed: NORMAL_FAILS });
});

test("live ride, pings overdue: says there's no recent update", async ({ page }) => {
  const ride = await seedRide({ kind: "live", pings: false });
  const t = (min) => new Date(Date.now() - min * 60e3).toISOString().replace(/\.\d+Z/, "Z");
  await mock.pings([0, 1, 2].map((i) => ({ t: t(150 - i * 10), lon: ride.line[i][0], lat: ride.line[i][1] })));
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("No update for");
});

test("live ride, tracking turned off: done for today", async ({ page }) => {
  const ride = await seedRide({ kind: "live", pings: false });
  const t = (min) => new Date(Date.now() - min * 60e3).toISOString().replace(/\.\d+Z/, "Z");
  await mock.pings([
    { t: t(30), lon: ride.line[0][0], lat: ride.line[0][1] },
    { t: t(20), lon: ride.line[1][0], lat: ride.line[1][1], event: "Tracking turned off from device." },
  ]);
  await page.goto(SITE);
  // GUESS: the KML Event text Garmin sends when tracking stops; map-init.js isTrackingOffEvent decides.
  await expect(page.locator("#status-line")).toContainText(/Done riding for today|Not riding/);
});

test("live ride before the first ping: waiting", async ({ page }) => {
  await seedRide({ kind: "live", pings: false });
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("waiting for the first ping");
});

test("upcoming ride: shows the start date", async ({ page, log }) => {
  await seedRide({ kind: "planned" });
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("Starts");
  expectClean(log, { allowFailed: NORMAL_FAILS });
});

test("finished ride: archived pings come from KV, not Garmin", async ({ page }) => {
  const ride = await seedRide({ kind: "archived" });
  const kv = await mock.kv();
  expect(JSON.parse(kv[`track:${ride.id}`]).features.length).toBe(18);
  await mock.pings([]); // Garmin forgets: the map must still show the ride
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("Ride finished");
});

test("no rides yet: the map still opens", async ({ page, log }) => {
  await page.goto(SITE);
  await expect(page.locator("#map")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expectClean(log, { allowFailed: NORMAL_FAILS });
});

test("private tracker: followers need the viewer password", async ({ page }) => {
  test.skip(!KIT, "private maps are kit only");
  await seedRide({ kind: "live" });
  await mock.admin("PUT", "/admin/viewer", { password: "letmein" });
  await page.goto(SITE);
  const lock = page.locator(".lock-card");
  await expect(lock).toContainText("This ride is private");
  await lock.locator("input").fill("wrong");
  await lock.locator("button").click();
  await expect(lock).toContainText("didn't work");
  await lock.locator("input").fill("letmein");
  await lock.locator("button").click();
  await expect(lock).toBeHidden();
  await expect(page.locator("#status-line")).toContainText("Riding");
});

test("photo album: a ride with no photos says so", async ({ page, log }) => {
  await seedRide();
  await page.goto(SITE + "album.html");
  await expect(page.locator("body")).toContainText("No photo folder is linked");
  expectClean(log, { allowFailed: NORMAL_FAILS });
});

test.describe("installed follower app (RideTracker)", () => {
  test.use({ standalone: true });
  test("Map and Photo album tabs only", async ({ page }) => {
    await seedRide();
    await page.goto(SITE + "?app=map");
    const tabs = page.locator("nav, .rs-tabs").filter({ hasText: "Map" }).last();
    await expect(tabs).toContainText("Photo album");
    await expect(tabs).not.toContainText("Workshop");
  });
});
