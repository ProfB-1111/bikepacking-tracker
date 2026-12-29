// Studio's Ride at a glance: highest point, longest day, most climbing in a
// day, and the average day (finished riding days only).
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { seedRide, geo } from "../lib/seed.mjs";

test.use({ who: "rider" });

const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
// Noon on the rider's day (UTC-5), so days never split at midnight.
const noon = (daysAgo) => { const k = new Date(Date.now() - 5 * 3600e3 - daysAgo * DAY).toISOString().slice(0, 10); return Date.parse(`${k}T12:00:00-05:00`); };
const OFF = "Tracking turned off from device.";
const line = Array.from({ length: 121 }, (_, i) => [+(-72.7 + 0.01 * i).toFixed(5), 44.2, 300]);
// Points a to b of the line, a height each, 10 min apart from `t0`.
const day = (t0, a, b, ele, end) => line.slice(a, b + 1).map((c, i) => ({ t: iso(t0 + i * 10 * 60e3), lon: c[0], lat: c[1], ele: ele(i), ...(end && i === b - a ? { event: OFF } : {}) }));
const rideCard = (page) => page.locator("#cards a.card.ride");
const rec = (page, k) => rideCard(page).locator(`.rec.${k}`);
const num = async (loc) => parseFloat((await loc.innerText()).replace(/[^\d.]/g, ""));

async function ride(start, plan = true) {
  const r = await seedRide({ kind: "live", pings: false });
  await mock.admin("PUT", `/admin/rides/${r.id}/routes/main?name=Main%20route&role=main&file=main.gpx`, geo(line));
  await mock.admin("PUT", `/admin/rides/${r.id}`, { startUtc: iso(start - 3600e3), startDate: new Date(start).toISOString().slice(0, 10), ...(plan ? { dayPlan: { dist: [20000, 30000], climb: null, rest: 1, weekStart: 0 } } : {}) });
  return r;
}
// Day 1: 30 steps climbing 20 m each. Day 2: rest. Day 3: 45 flat steps.
const past = () => [...day(noon(3), 0, 30, (i) => 300 + 20 * i, true), ...day(noon(1), 30, 75, () => 500, true)];

test("records and the average day; a day still being ridden isn't averaged", async ({ page }, info) => {
  await ride(noon(3));
  // Today: a short stretch, still riding.
  const now = Date.now(), today = line.slice(75, 81).map((c, i) => ({ t: iso(now - (6 - i) * 60e3 * 2), lon: c[0], lat: c[1], ele: 400 }));
  await mock.pings([...past(), ...today]);
  await page.goto(SITE + "studio.html");
  await expect(rec(page, "peak")).toContainText("Highest point");
  await expect(rec(page, "peak").locator(".s")).toHaveText("Day 1");
  await expect(rec(page, "far").locator(".s")).toHaveText("Day 3");
  await expect(rec(page, "climb").locator(".s")).toHaveText("Day 1");
  expect(await num(rec(page, "peak").locator(".v"))).toBeGreaterThan(2850); // 900 m = 2,953 ft
  const step = 0.01 * 111.32 * Math.cos((44.2 * Math.PI) / 180) / 1.609344; // miles
  expect(Math.abs((await num(rec(page, "far").locator(".v"))) - 45 * step)).toBeLessThan(0.3);
  const avg = rideCard(page).locator(".avg");
  await expect(avg).toContainText("2 riding days, not counting today yet");
  expect(Math.abs((await num(avg.locator(".avg-v b").first())) - 37.5 * step)).toBeLessThan(0.3);
  const most = await num(rec(page, "climb").locator(".v"));
  expect(Math.abs((await num(avg.locator(".avg-v b").last())) - most / 2)).toBeLessThan(2);
  // Nothing spills out of its box.
  expect(await rideCard(page).evaluate((c) => [...c.querySelectorAll(".body *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline" && !e.closest("svg")).map((e) => e.className))).toEqual([]);
  if (process.env.SHOT) { await page.evaluate(() => document.fonts.ready); await rideCard(page).screenshot({ path: `${process.env.SHOT}-live-${info.project.name}.png` }); }
});

test("first day under way: records show, the average waits; done for today counts it", async ({ page }, info) => {
  await ride(Date.now(), false);
  const now = Date.now(), pts = (event) => line.slice(0, 8).map((c, i) => ({ t: iso(now - (9 - i) * 2 * 60e3), lon: c[0], lat: c[1], ele: 300 + 10 * i, ...(event && i === 7 ? { event } : {}) }));
  await mock.pings(pts());
  await page.goto(SITE + "studio.html");
  await expect(rec(page, "far").locator(".s")).toHaveText("Today");
  await expect(rideCard(page).locator(".avg")).toContainText("Fills in when today's riding is done");
  await mock.pings(pts(OFF));
  await page.reload();
  await expect(rideCard(page).locator(".avg")).toContainText("1 riding day");
  if (process.env.SHOT) await rideCard(page).screenshot({ path: `${process.env.SHOT}-day1-${info.project.name}.png` });
});

test("no elevations: distance only, no zero heights", async ({ page }) => {
  await ride(noon(3));
  await mock.pings(past().map((p) => ({ ...p, ele: null })));
  await page.goto(SITE + "studio.html");
  await expect(rec(page, "far")).toBeVisible();
  await expect(rec(page, "peak")).toHaveCount(0);
  await expect(rec(page, "climb")).toHaveCount(0);
  await expect(rideCard(page).locator(".avg-v b")).toHaveCount(1);
});

test("upcoming and finished rides", async ({ page }, info) => {
  const r = await seedRide({ kind: "planned" });
  await page.goto(SITE + "studio.html");
  await expect(rec(page, "peak")).toContainText(/Highest point.*Mile 2\d/s);
  await expect(rideCard(page).locator(".avg")).toHaveCount(0);
  if (process.env.SHOT) await rideCard(page).screenshot({ path: `${process.env.SHOT}-planned-${info.project.name}.png` });
  await mock.reset();
  const f = await ride(noon(3));
  await mock.pings(past());
  await mock.admin("POST", `/admin/rides/${f.id}/archive`, { endUtc: iso(noon(1) + 10 * 3600e3) });
  await page.goto(SITE + "studio.html");
  await expect(rideCard(page)).toContainText("The whole ride");
  await expect(rec(page, "far").locator(".s")).toHaveText("Day 3");
  await expect(rideCard(page).locator(".avg")).toContainText("2 riding days");
  if (process.env.SHOT) await rideCard(page).screenshot({ path: `${process.env.SHOT}-finished-${info.project.name}.png` });
});
