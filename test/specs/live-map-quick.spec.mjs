// The Live map asks for everything at once, keeps routes and recorded days on
// the phone, and still always asks for the newest position.
import { test, expect, SITE, REPO, KIT, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";
import fs from "node:fs";
import path from "node:path";

test.skip(!fs.readFileSync(path.join(REPO, "site/js/map-init.js"), "utf8").includes("loadKept"), "this copy's map doesn't keep routes yet");
test.use({ hour: 15 });

// Every fetch of the page: "path cache-mode"; later = the phone's clock, minutes on.
async function watch(page, later = 0) {
  await page.addInitScript((ms) => {
    window.__asked = [];
    const real = window.fetch, now = Date.now;
    if (ms) Date.now = () => now() + ms;
    window.fetch = (url, o) => { window.__asked.push(`${new URL(url, location.href).pathname} ${o?.cache || "default"}`); return real(url, o); };
  }, later * 60e3);
}
const opened = async (page, ride) => {
  await expect(page.locator("#ride-name")).toHaveText(ride.name);
  await page.waitForFunction(() => window.tracker.days && window.tracker.ride);
  return page.evaluate(() => window.__asked);
};
const modes = (list, re) => [...new Set(list.filter((x) => re.test(x)).map((x) => x.split(" ")[1]))];

test("routes are kept on the phone, the position never", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await watch(page, 20);
  await page.goto(SITE);
  const list = await opened(page, ride);
  expect(modes(list, /\/routes\//)).toEqual(["force-cache"]);
  expect(modes(list, /\/track /)).toEqual(["no-store"]);
  expect(modes(list, /\/rides\/[^/]+ /)).toEqual(["no-store"]);
});

test("a route saved minutes ago isn't kept yet", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await watch(page);
  await page.goto(SITE);
  expect(modes(await opened(page, ride), /\/routes\//)).toEqual(["no-store"]);
});

test("the next visit asks for the ride along with the list, each once, and shows the news", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await watch(page);
  await page.goto(SITE);
  await opened(page, ride);
  await mock.later(120); // past the Worker's own short memory
  const c = ride.line[24];
  await mock.pings([...ride.pings, { t: new Date(Date.now() - 60e3).toISOString(), lon: c[0], lat: c[1], ele: c[2] }]);
  await page.reload();
  const list = (await opened(page, ride)).filter((x) => /\/rides/.test(x) && !/social|routes|trail/.test(x)).map((x) => x.split(" ")[0]);
  expect(list).toEqual(["/rides", `/rides/${ride.id}`, `/rides/${ride.id}/track`]);
  expect(await page.evaluate(() => window.tracker.trackData.features.length)).toBe(ride.pings.length + 1);
});

test("another ride's link opens that ride, whatever was open last", async ({ page }) => {
  const live = await seedRide({ kind: "live" });
  await page.goto(SITE);
  await expect(page.locator("#ride-name")).toHaveText(live.name);
  await page.waitForFunction(() => localStorage.getItem("map.last"));
  const other = await mock.admin("POST", "/admin/rides", { name: "Some other ride", startUtc: "2030-01-01T00:00:00Z", startDate: "2030-01-01" });
  await page.goto(`${SITE}?ride=${other.id}`);
  await expect(page.locator("#ride-name")).toHaveText("Some other ride");
  await expect(page.locator("#status-line")).toContainText("Starts");
});

test("private map, a password this phone doesn't have any more: asks, then opens", async ({ page }) => {
  test.skip(!KIT, "private maps are kit only");
  const ride = await seedRide({ kind: "live" });
  await page.goto(SITE);
  await opened(page, ride); // remembered: the next visit asks ahead
  await mock.admin("PUT", "/admin/viewer", { password: "letmein" });
  await page.reload();
  const lock = page.locator(".lock-card");
  await expect(lock).toContainText("This ride is private");
  await lock.locator("input").fill("letmein");
  await lock.locator("button").click();
  await opened(page, ride);
  expect(await page.evaluate(() => window.tracker.trackData.features.length)).toBe(ride.pings.length);
});
