// Studio home once the day's riding is over: Today ends where the rider
// stopped, Tomorrow starts there, and riding on puts both back to the plan.
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

test.use({ who: "rider", hour: 15 });

const ms = (min) => Date.now() - min * 60e3;
const t = (min) => new Date(ms(min)).toISOString().replace(/\.\d+Z/, "Z");
const OFF = "Tracking turned off from device.";

// A live ride with a 10 km daily plan; about 900 m between route points.
async function ride() {
  const r = await seedRide({ kind: "live", pings: false });
  await mock.admin("PUT", `/admin/rides/${r.id}`, { dayPlan: { dist: [8000, 10000], climb: null, rest: 0, weekStart: null } });
  // n points of the route, 5 min apart, the last one `end` min ago.
  const ridden = (n, end = 20, event) => r.line.slice(0, n).map((c, i) => ({ t: t(end + (n - 1 - i) * 5), lon: c[0], lat: c[1], ele: c[2], ...(event && i === n - 1 ? { event } : {}) }));
  return { ...r, ridden };
}
const card = (page, title) => page.locator("#cards .card", { has: page.locator("h2", { hasText: title }) });
// Where a card's stretch starts (a) or ends (b): its planner link, as [lat, lon].
const spot = async (page, title, which) => new URL(await card(page, title).getAttribute("href"), SITE).searchParams.get(which).split(",").map(Number);
const near = (got, c) => { expect(Math.abs(got[0] - c[1])).toBeLessThan(0.002); expect(Math.abs(got[1] - c[0])).toBeLessThan(0.002); };
const open = async (page) => { await page.goto(SITE + "studio.html"); await expect(card(page, "Tomorrow at a glance")).toBeVisible(); };

test("riding: today and tomorrow follow the plan", async ({ page }) => {
  const r = await ride();
  await mock.pings(r.ridden(7));
  await open(page);
  await expect(page.locator("#ride-pill")).toHaveText("Live · Day 1");
  await expect(card(page, "Today at a glance")).toContainText("left in today's plan");
  expect(await spot(page, "Tomorrow at a glance", "a")).toEqual(await spot(page, "Today at a glance", "b"));
  expect((await spot(page, "Tomorrow at a glance", "a"))[1]).toBeGreaterThan(r.line[9][0]);
});

test("tracking turned off: today ends there and tomorrow starts there; riding again goes back", async ({ page }) => {
  const r = await ride();
  await mock.pings(r.ridden(7, 20, OFF));
  await open(page);
  await expect(page.locator("#ride-pill")).toHaveText("Day 1 · Done for today");
  await expect(card(page, "Today at a glance")).toContainText(/Done for today, stopped at \d+:\d\d [AP]M\. Tomorrow starts from here\./);
  await expect(card(page, "Today at a glance")).not.toContainText("left in today's plan");
  near(await spot(page, "Today at a glance", "b"), r.line[6]);
  near(await spot(page, "Tomorrow at a glance", "a"), r.line[6]);
  await expect(page.locator("#wx-tomorrow")).toContainText("Morning, mile 3");

  // A message from the same spot isn't riding again.
  const c = r.line[6], more = r.line[8];
  await mock.pings([...r.ridden(7, 20, OFF), { t: t(10), lon: c[0], lat: c[1] }]);
  await open(page);
  await expect(page.locator("#ride-pill")).toHaveText("Day 1 · Done for today");

  await mock.pings([...r.ridden(7, 20, OFF), { t: t(2), lon: more[0], lat: more[1] }]);
  await open(page);
  await expect(page.locator("#ride-pill")).toHaveText("Live · Day 1");
  await expect(card(page, "Today at a glance")).toContainText("left in today's plan");
  expect((await spot(page, "Tomorrow at a glance", "a"))[1]).toBeGreaterThan(r.line[9][0]);
});

test("stopped past the plan: tomorrow starts where the rider is, not behind them", async ({ page }) => {
  const r = await ride();
  await mock.pings(r.ridden(16, 5, OFF));
  await open(page);
  await expect(card(page, "Today at a glance")).toContainText("Past your plan!");
  near(await spot(page, "Tomorrow at a glance", "a"), r.line[15]);
});

test("the recorded ride arriving also ends the day; later pings further on don't count as over", async ({ page }) => {
  const r = await ride();
  // Pings stop at point 5; the recording goes on to point 7.
  await mock.pings(r.ridden(6, 30));
  const points = r.line.slice(0, 8).map((c, i) => [Math.round(ms(20 + (7 - i) * 5) / 1000), ...c]);
  await mock.admin("PUT", `/admin/rides/${r.id}/trail`, { points });
  await open(page);
  await expect(page.locator("#ride-pill")).toHaveText("Day 1 · Done for today");
  near(await spot(page, "Tomorrow at a glance", "a"), r.line[7]);

  const c = r.line[9];
  await mock.pings([...r.ridden(6, 30), { t: t(3), lon: c[0], lat: c[1] }]);
  await open(page);
  await expect(page.locator("#ride-pill")).toHaveText("Live · Day 1");
});

test("tracking switched off before riding anywhere: still a normal day", async ({ page }) => {
  const r = await ride();
  await mock.pings([{ t: t(20), lon: r.line[0][0], lat: r.line[0][1], event: OFF }]);
  await open(page);
  await expect(page.locator("#ride-pill")).toHaveText("Live · Day 1");
});

test("no daily plan: says the day is done, no tomorrow card", async ({ page }) => {
  const r = await seedRide({ kind: "live", pings: false });
  await mock.pings([0, 1, 2, 3].map((i) => ({ t: t(35 - i * 5), lon: r.line[i][0], lat: r.line[i][1], ...(i === 3 ? { event: OFF } : {}) })));
  await page.goto(SITE + "studio.html");
  await expect(card(page, "Today at a glance")).toContainText("Done for today, stopped at");
  await expect(card(page, "Today at a glance")).toContainText("Set a daily plan");
  await expect(card(page, "Tomorrow at a glance")).toHaveCount(0);
});
