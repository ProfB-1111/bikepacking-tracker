// Planner: today's weather on the map (Evan, 2027-01-02, kit issue 64). The same
// card as Studio's Today at a glance; "now" follows the phone, the day's end stays put.
import fs from "node:fs";
import path from "node:path";
import { test, expect, SITE, REPO, mock, expectClean } from "../lib/site.mjs";
import { NORMAL_FAILS } from "../lib/expected.mjs";
import { seedRide } from "../lib/seed.mjs";

test.skip(!fs.existsSync(path.join(REPO, "site/plan/weather.js")), "this copy's planner has no weather yet");
test.use({ hour: 15 });
const plan = { dist: [16000, 24000], climb: null, rest: 1, weekStart: null };
const btn = (page) => page.locator("#btn-wx"), dlg = (page) => page.locator(".wx-dlg");
const titles = (page) => dlg(page).locator(".wx-place").allTextContents();
const mileOf = (t) => Number(/mile (\d+)/.exec(t)?.[1]);

// Forecast requests: the places asked for.
function asked(page) {
  const list = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.hostname === "api.open-meteo.com") { const g = (k) => u.searchParams.get(k).split(",").map(Number); list.push(g("latitude").map((lat, i) => [lat, g("longitude")[i]])); } });
  return list;
}
async function open(page, opts, dayPlan = plan) {
  const ride = await seedRide(opts);
  if (dayPlan) await mock.admin("PUT", `/admin/rides/${ride.id}`, { dayPlan });
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  return ride;
}
const at = (c) => ({ longitude: c[0], latitude: c[1], accuracy: 20 });

test("the button shows the weather; a tap opens Studio's card, from the last ping", async ({ page, log }) => {
  await open(page);
  await expect(btn(page)).toContainText("50°");
  const b = await btn(page).boundingBox(), net = await page.locator("#net").boundingBox(), map = await page.locator("#map").boundingBox();
  expect(b.x - map.x).toBeLessThan(20);
  expect(b.y).toBeGreaterThan(net.y + net.height);
  if (process.env.PIC) { await page.waitForTimeout(1000); await page.screenshot({ path: `${process.env.PIC}-button-${test.info().project.name}.png` }); }
  await btn(page).click();
  for (const t of ["Today's weather", "where you last pinged", "feels 50°F", "For severe weather info:", "Open-Meteo.com"]) await expect(dlg(page)).toContainText(t);
  await expect.poll(() => titles(page)).toEqual([expect.stringMatching(/^Now, mile \d+$/), expect.stringMatching(/^(Afternoon|Evening|Tonight), mile \d+$/)]);
  await expect(dlg(page).locator(".wx-hour")).toHaveCount(24);
  if (process.env.PIC) await page.screenshot({ path: `${process.env.PIC}-card-${test.info().project.name}.png` });
  expect(await dlg(page).evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  expect(await page.evaluate(() => window.__plan.a)).toBeNull(); // the tap didn't reach the map
  await page.getByRole("button", { name: "Close weather" }).click();
  await expect(dlg(page)).toBeHidden();
  expectClean(log, { allowFailed: NORMAL_FAILS });
});

test("now follows the phone; the day's end stays put", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"], { origin: new URL(SITE).origin });
  const list = asked(page);
  await page.clock.install();
  // The browser's own clock doesn't jump ahead with the page's: no kept positions.
  await page.addInitScript(() => { const g = navigator.geolocation, ask = g.getCurrentPosition.bind(g); g.getCurrentPosition = (ok, no, o) => ask(ok, no, { ...o, maximumAge: 0 }); });
  const ride = await seedRide();
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { dayPlan: plan });
  await context.setGeolocation(at(ride.line[18]));
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  await page.clock.runFor(2000);
  await expect(btn(page)).toContainText("50°");
  await btn(page).click();
  await expect(dlg(page)).toContainText("where you are");
  await expect.poll(async () => (await titles(page)).length).toBe(2);
  const first = await titles(page);
  const end = list.at(-1)[1];
  await context.setGeolocation(at(ride.line[23])); // on along the route
  for (let i = 0; i < 7; i++) { await page.clock.runFor(60e3); await page.waitForTimeout(100); }
  await expect.poll(async () => mileOf((await titles(page))[0])).toBeGreaterThan(mileOf(first[0]));
  for (let i = 0; i < 12; i++) { await page.clock.runFor(60e3); await page.waitForTimeout(50); }
  const second = await titles(page);
  expect(mileOf(second[1])).toBe(mileOf(first[1]));
  expect(list.at(-1)[0][0]).toBeCloseTo(ride.line[23][1], 2); // asked for where the phone is now
  for (const l of list) expect(l[1]).toEqual(end);
});

test("no permission to use the phone's position: not asked until the button is tapped; the ping is used", async ({ page }) => {
  await page.addInitScript(() => { window.__gps = 0; navigator.geolocation.getCurrentPosition = (ok, no) => { window.__gps++; no({ code: 1 }); }; });
  await open(page);
  await expect(btn(page)).toContainText("50°");
  expect(await page.evaluate(() => window.__gps)).toBe(0);
  await btn(page).click();
  await expect(dlg(page)).toContainText("allow location for this site");
  await expect(dlg(page)).toContainText("where you last pinged");
  expect(await page.evaluate(() => window.__gps)).toBe(1);
});

test("a phone far from the route isn't on the ride", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"], { origin: new URL(SITE).origin });
  await context.setGeolocation({ longitude: 2.35, latitude: 48.85 });
  await open(page);
  await btn(page).click();
  await page.waitForTimeout(800);
  await expect(dlg(page)).toContainText("where you last pinged");
});

const off = (ride) => [...ride.pings, { ...ride.pings.at(-1), t: new Date(Date.now() - 60e3).toISOString().replace(/\.\d+Z/, "Z"), event: "Tracking turned off from device." }];

test("no daily plan: one place, also when done for today", async ({ page }) => {
  const ride = await open(page, {}, null);
  await btn(page).click();
  await expect(dlg(page).locator(".wx-hour")).toHaveCount(24);
  expect(await titles(page)).toEqual([]);
  await mock.pings(off(ride));
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  await page.waitForTimeout(1500);
  await btn(page).click();
  await expect(dlg(page)).toContainText("Today's weather");
  await expect(dlg(page).locator(".wx-hour")).toHaveCount(24);
  expect(await titles(page)).toEqual([]);
});

test("done for today: tomorrow's weather, as Studio's Tomorrow at a glance but with the hours from now on", async ({ page, network }) => {
  const ride = await open(page);
  await expect(btn(page)).toContainText("50°");
  await expect(btn(page)).not.toContainText("Tomorrow");
  await mock.pings(off(ride));
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  await expect(btn(page)).toHaveText("⛅57°Tomorrow");
  if (process.env.PIC) { await page.waitForTimeout(1000); await page.screenshot({ path: `${process.env.PIC}-done-${test.info().project.name}.png` }); }
  await btn(page).click();
  await expect(dlg(page)).toContainText("Tomorrow's weather");
  const words = (l) => l.evaluate((d) => [d.querySelector("h2").textContent, d.querySelector(".wx-now").textContent, d.querySelector(".wx-rows").textContent, d.querySelectorAll(".wx-hours")[1].textContent]);
  const here = await words(dlg(page));
  // At camp the hours start now (the made-up forecast is in GMT) and run on to noon.
  const hours = await dlg(page).locator(".wx-hours").first().locator(".wx-h-time").allTextContents();
  const now = await page.evaluate(() => new Date(Math.round(Date.now() / 3600e3) * 3600e3).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "UTC" }));
  expect(hours[0]).toBe(now);
  expect(hours.at(-1)).toBe("12 PM");
  expect(hours).toContain("5 AM");
  expect(await titles(page)).toEqual([expect.stringMatching(/^From now to morning, mile \d+$/), expect.stringMatching(/^Afternoon, mile \d+$/)]);
  if (process.env.PIC) await page.screenshot({ path: `${process.env.PIC}-tomorrow-${test.info().project.name}.png` });
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && !!navigator.serviceWorker.controller);
  await network(false);
  await page.reload();
  await expect(btn(page)).toHaveText("⛅57°Tomorrow");
  await network(true);
  await page.goto(SITE + "studio.html");
  await expect(page.locator("#wx-tomorrow")).toContainText("Afternoon");
  await page.locator("#wx-tomorrow .wx-ic").click();
  expect(here).toEqual(await words(dlg(page)));
  // Studio's own card still starts in the morning.
  expect((await titles(page))[0]).toMatch(/^Morning, mile \d+$/);
  await expect(dlg(page).locator(".wx-h-time").first()).toHaveText("5 AM");
});

test("no signal: the saved forecast still opens", async ({ page, network }) => {
  await open(page);
  await expect(btn(page)).toContainText("50°");
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && !!navigator.serviceWorker.controller);
  await page.waitForTimeout(500);
  await network(false);
  await page.reload();
  await expect(btn(page)).toContainText("50°");
  await btn(page).click();
  await expect(dlg(page).locator(".wx-hour")).toHaveCount(24);
  await expect(dlg(page)).toContainText("Updated");
  await expect(dlg(page).locator(".wx-local")).toBeHidden();
});

for (const kind of ["planned", "archived"]) test(`no button on a ride that isn't under way (${kind})`, async ({ page }) => {
  await open(page, { kind });
  await expect.poll(() => page.evaluate(() => window.__plan.routes.length)).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  await expect(btn(page)).toBeHidden();
});
