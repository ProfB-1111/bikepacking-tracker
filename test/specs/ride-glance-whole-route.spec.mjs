// The map on Studio's Ride at a glance opens the live map on the whole route
// with the icons off, just that once; any other way in still shows the rider.
import { test, expect, expectClean, SITE, mock } from "../lib/site.mjs";
import { geo } from "../lib/seed.mjs";
import { NORMAL_FAILS, TRACKER_KNOWN } from "../lib/expected.mjs";

test.use({ who: "rider" });

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
const LONG = Array.from({ length: 301 }, (_, i) => [-72.7, +(42 + i / 111.32).toFixed(5), 200]);
const pings = (now, n) => Array.from({ length: n }, (_, i) => ({ t: iso(now - (n - i) * 10 * 60e3), lon: -72.7, lat: LONG[i * 3][1], ele: 200 }));
const settle = (page) => page.waitForTimeout(700);
const state = (page) => page.evaluate(() => {
  const { map, latestMarker } = window.tracker, b = map.getBounds();
  const has = (km) => b.contains({ lat: 42 + km / 111.32, lng: -72.7 });
  return { whole: has(0) && has(300), icons: !window.tracker.iconsHidden, bike: !!latestMarker?.getMap?.() };
});

async function ride() {
  const now = Date.now();
  const r = await mock.admin("POST", "/admin/rides", { name: "Long one", startUtc: iso(now - 30 * 3600e3), startDate: iso(now - 30 * 3600e3).slice(0, 10), intervalMin: 10 });
  await mock.admin("PUT", `/admin/rides/${r.id}/routes/main?name=Main&role=main&file=main.gpx`, geo(LONG));
  await mock.pings(pings(now, 10));
  return { r, now };
}
const open = async (page) => { await expect(page.locator("#status-line")).toContainText("Riding"); await settle(page); };

test("the card's map: whole route, icons off, stays put, not remembered", async ({ page, log }) => {
  const { now } = await ride();
  await page.goto(SITE + "studio.html");
  await page.locator("#cards .card.ride a.pic").click();
  await open(page);
  expect(await state(page)).toMatchObject({ whole: true, icons: false });
  expect(page.url()).not.toContain("view=");
  expect(page.url()).toContain("ride=");
  // New positions leave the view and the icons as they are.
  await mock.pings(pings(now + 60e3, 13));
  await page.evaluate(() => refreshLive());
  await settle(page);
  expect(await page.evaluate(() => window.tracker.trackData.features.length)).toBe(13);
  expect(await state(page)).toMatchObject({ whole: true, icons: false });
  // The icons come back with the usual button, which then goes (no photos here).
  const b = page.locator("#btn-photos");
  await expect(b).toHaveText("Show icons");
  if (process.env.SHOT_PNG) await page.screenshot({ path: process.env.SHOT_PNG });
  await b.click();
  await expect(b).toBeHidden();
  expect(await state(page)).toMatchObject({ whole: true, icons: true });
  // Opened anew: on the rider, icons on.
  await page.reload();
  await open(page);
  expect(await state(page)).toMatchObject({ whole: false, icons: true });
  expectClean(log, { allowFailed: [...NORMAL_FAILS, ...TRACKER_KNOWN] });
});

test("any other way in: on the rider, icons on", async ({ page }) => {
  const { r } = await ride();
  await page.goto(`${SITE}?ride=${r.id}`);
  await open(page);
  expect(await state(page)).toMatchObject({ whole: false, icons: true });
});
