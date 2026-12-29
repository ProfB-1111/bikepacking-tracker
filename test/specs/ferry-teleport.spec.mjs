// A ferry (or bus, train) taken with tracking off is marked as a teleport, also
// when the recorded activity ran on a little after "tracking turned off".
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { geo } from "../lib/seed.mjs";

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
const MIN = 60e3;
const OFF = "Tracking turned off from device.";

for (const recorded of [false, true]) test(`Wellington to Picton, ${recorded ? "with" : "without"} a recorded track`, async ({ page }) => {
  // Noon in New Zealand, two days ago.
  const T = Date.parse(`${iso(Date.now() - 2 * 86400e3).slice(0, 10)}T00:00:00Z`);
  const r = await mock.admin("POST", "/admin/rides", { name: "Ferry", startUtc: iso(T - 4 * 3600e3), startDate: iso(T).slice(0, 10), intervalMin: 10 });
  await mock.admin("PUT", `/admin/rides/${r.id}/routes/main?name=Main&role=main&file=main.gpx`, geo(Array.from({ length: 60 }, (_, i) => [174 - i * 0.01, -41.29, 20])));
  const leg = (from, lon, n) => Array.from({ length: n }, (_, i) => ({ min: from + i * 10, lon: +(lon - i * 0.02).toFixed(5), lat: -41.29 }));
  const a = leg(-30, 174.84, 4), b = leg(240, 174.0, 6);
  await mock.pings([...a, ...b].map((p) => ({ t: iso(T + p.min * MIN), lon: p.lon, lat: p.lat, ele: 20, ...(p === a.at(-1) ? { event: OFF } : {}) })));
  if (recorded) {
    const pts = (from, lon, n) => Array.from({ length: n }, (_, i) => [Math.round((T + (from + i) * MIN) / 1000), +(lon - i * 0.002).toFixed(5), -41.29, 20]);
    // Runs on for 5 minutes after tracking went off, and starts again in Picton.
    await mock.admin("PUT", `/admin/rides/${r.id}/trail`, { points: [...pts(-30, 174.84, 36), ...pts(235, 174.01, 56)] });
  }
  await page.goto(SITE);
  await expect(page.locator("#profile-stats")).toContainText("In view");
  const key = await page.evaluate(() => window.tracker.days.teleports[0]?.fromKey);
  expect(await page.evaluate(() => window.tracker.days.teleports.length)).toBe(1);
  await expect(page.locator("#profile-svg .pf-tp-label")).toContainText("teleport");
  await page.evaluate((k) => selectDay(k, true), key);
  await page.waitForTimeout(1000);
  await expect(page.locator("#profile-svg .pf-tp-label")).toContainText("teleport");
  expect(await page.evaluate(() => window.tracker.teleportObjs.length)).toBe(3);
});
