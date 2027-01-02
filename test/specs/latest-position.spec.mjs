// "Latest position" on the live map (ride-studio issue 45): the last three dots
// fill 80% of the elevation profile, the route ahead the rest. And on the
// Studio home only the picture of Ride at a glance opens the map (issue 44).
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { geo } from "../lib/seed.mjs";

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
const OFF = "Tracking turned off from device.";
const lat = (km) => +(42 + km / 111.32).toFixed(6);
// 300 km due north, a point every 100 m, gently up and down.
const LINE = Array.from({ length: 3001 }, (_, i) => [-72.7, lat(i / 10), 300 + Math.round(100 * Math.sin(i / 40))]);

// kms: where each position was, 10 minutes apart, the last a minute ago.
async function ride(kms, { event, lonOff = 0 } = {}) {
  const now = Date.now();
  const r = await mock.admin("POST", "/admin/rides", { name: "Long one", startUtc: iso(now - 30 * 3600e3), startDate: iso(now - 30 * 3600e3).slice(0, 10), intervalMin: 10 });
  await mock.admin("PUT", `/admin/rides/${r.id}/routes/main?name=Main&role=main&file=main.gpx`, geo(LINE));
  const pings = kms.map((km, i) => ({ t: iso(now - (kms.length - 1 - i) * 600e3 - 60e3), lon: -72.7 + (i >= kms.length - 3 ? lonOff : 0), lat: lat(km), ele: 300 }));
  if (event) pings[pings.length - 1].event = event;
  await mock.pings(pings);
  return r;
}

async function tapLatest(page) {
  await page.goto(SITE);
  await expect(page.locator("#profile-stats")).toContainText("In view");
  await page.waitForTimeout(1500); // the opening view settles
  // The test map's lines sit over the button; Google's don't.
  await page.locator("#btn-fit-today").evaluate((b) => b.click());
  await page.waitForTimeout(1500);
  return page.evaluate(() => {
    const b = window.tracker.map.getBounds(), c = document.querySelector('#profile-svg circle[fill="#ff6a00"]');
    const svg = document.querySelector("#profile-svg"), W = svg.viewBox.baseVal.width;
    const axis = [...svg.querySelectorAll('text[text-anchor="middle"]')].map((t) => t.textContent);
    const seen = [];
    for (let k = -30; k <= 90; k += 0.01) if (b.contains({ lat: 42 + k / 111.32, lng: -72.7 })) seen.push(k);
    return {
      south: seen[0], north: seen.at(-1), zoom: window.tracker.map.getZoom(),
      dotAt: c && (c.getAttribute("cx") - 48) / (W - 60), lines: svg.querySelectorAll('path[fill="none"]').length,
      stats: document.querySelector("#profile-stats").textContent, axis,
    };
  });
}
const spread = (...ks) => ks;

for (const [name, kms, behind] of [["steady", spread(0, 3, 6, 9, 12, 15, 18), 6], ["fast", spread(0, 8, 16, 24, 32, 40), 16]])
  test(`riding ${name}: the last three dots, with the route ahead as the last fifth`, async ({ page }) => {
    await ride(kms);
    const v = await tapLatest(page);
    const end = kms.at(-1);
    expect(v.dotAt).toBeCloseTo(0.8, 1);
    expect(v.south).toBeLessThan(end - behind + 0.05);
    expect(v.north).toBeGreaterThan(end + behind / 4 - 0.15);
    expect(v.north - v.south).toBeLessThan(behind * 1.25 * 2.9);
  });

test("day over (the tent is on the map): the button still works", async ({ page }) => {
  await ride([0, 3, 6, 9, 12, 15, 18], { event: OFF });
  const v = await tapLatest(page);
  expect(v.dotAt).toBeCloseTo(0.8, 1);
  expect(v.south).toBeGreaterThan(5);
});

test("stopped for lunch: closes in on the spot, and the profile still draws", async ({ page }) => {
  await ride([0, 3, 6, 9, 12, 12.004, 12.001, 12.003], { event: undefined });
  const v = await tapLatest(page);
  expect(v.zoom).toBeGreaterThanOrEqual(16);
  expect(v.zoom).toBeLessThanOrEqual(17);
  expect(v.south).toBeLessThan(12);
  expect(v.north).toBeGreaterThan(12.003);
  expect(v.dotAt).toBeCloseTo(0.8, 1);
  expect(v.lines).toBeGreaterThanOrEqual(2); // ridden and ahead
  expect(new Set(v.axis).size).toBe(v.axis.length); // not the same mile over and over
});

test("lunch off the route: close in, not stretched back to the route", async ({ page }) => {
  await ride([0, 3, 6, 9, 12, 12.001, 12.002], { lonOff: 0.02 });
  const v = await tapLatest(page);
  expect(v.zoom).toBeGreaterThanOrEqual(16);
});

test("Studio: only the picture of Ride at a glance opens the live map", async ({ page }) => {
  const r = await ride([0, 3, 6, 9]);
  await mock.admin("PUT", `/admin/rides/${r.id}`, { dayPlan: { dist: [20000, 30000], climb: null, rest: 1, weekStart: 0 } });
  await page.goto(`${SITE}studio.html`);
  const card = page.locator("#cards .card.ride");
  await expect(card.locator("a.pic")).toHaveAttribute("href", /^\.\/\?ride=/);
  await expect(card.locator('a[href*="?ride="]:not(.strip a)')).toHaveCount(1); // the day squares open their own day
  await expect(card.locator(".when")).toHaveText(/^Estimated \d+ days? from your plan$/); // issue 61
  await card.locator(".when").click();
  await card.locator(".hero").click();
  expect(page.url()).toContain("studio.html");
  await card.locator("a.pic").click();
  await expect(page).toHaveURL(/\?ride=/);
});
