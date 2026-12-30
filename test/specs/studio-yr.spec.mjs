// Studio home's weather boxes open the full forecast on Yr while there's signal.
import fs from "node:fs";
import path from "node:path";
import { test, expect, SITE, REPO, mock } from "../lib/site.mjs";
import { openMeteo } from "../lib/fakes.mjs";
import { seedRide } from "../lib/seed.mjs";

test.skip(!fs.readFileSync(path.join(REPO, "site/js/studio-home.js"), "utf8").includes("data-out"), "this copy's weather doesn't link to Yr yet");
test.use({ who: "rider", hour: 15 });
const YR = /^https:\/\/www\.yr\.no\/en\/forecast\/hourly-table\/(-?\d+\.\d{3}),(-?\d+\.\d{3})\?i=(\d)$/;
const plan = { dist: [16000, 24000], climb: null, rest: 1, weekStart: null };
const opened = (page) => page.evaluate(() => window.__opened);
async function open(page, ride) {
  if (ride) await mock.admin("PUT", `/admin/rides/${ride.id}`, { dayPlan: plan });
  await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
  await page.goto(SITE + "studio.html");
  await expect(page.locator("#net")).toContainText("Online");
}

test("Today opens Yr where the rider last pinged; the circle still only refreshes", async ({ page }) => {
  const ride = await seedRide();
  await open(page);
  await expect(page.locator("#wx-today")).toContainText("50°F");
  const url = page.url();
  await page.locator("#wx-today .wx-ic").click();
  const [lon, lat] = ride.line[17];
  expect(await opened(page)).toEqual([`https://www.yr.no/en/forecast/hourly-table/${lat.toFixed(3)},${lon.toFixed(3)}?i=0`]);
  await page.locator("#wx-today .wx-row").press("Enter");
  expect(await opened(page)).toHaveLength(2);
  await page.locator("#wx-today .qa-btn").click();
  await expect(page.locator("#wx-today .qa-pop")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("#btn-wx").click();
  await expect(page.locator("#btn-wx")).not.toHaveClass(/busy/);
  expect(await opened(page)).toHaveLength(2);
  expect(page.url()).toBe(url);
});

test("Tomorrow opens Yr on tomorrow, at the start or the end of the day", async ({ page }) => {
  await open(page, await seedRide());
  const box = page.locator("#wx-tomorrow");
  await expect(box).toContainText("Afternoon");
  await box.locator(".wx-row").click();
  await box.getByText("Morning").click();
  await box.getByText("Afternoon").click();
  const got = (await opened(page)).map((u) => YR.exec(u));
  expect(got.map((m) => m?.[3])).toEqual(["1", "1", "1"]);
  expect(got[0][0]).toBe(got[1][0]);
  expect(got[2][0]).not.toBe(got[1][0]);
});

test("Day 1 of a planned ride opens Yr on the start day", async ({ page }) => {
  await open(page, await seedRide({ kind: "planned" }));
  await expect(page.locator("#wx-day1")).toContainText("Afternoon");
  await page.locator("#wx-day1").getByText("Morning").click();
  expect(YR.exec((await opened(page))[0])?.[3]).toBe("5");
});

test("no signal: not a link, and one again when signal is back", async ({ page, network }) => {
  await seedRide();
  await open(page);
  const row = page.locator("#wx-today .wx-row");
  await expect(row).toHaveAttribute("role", "link");
  await network(false);
  await page.evaluate(() => { Object.defineProperty(navigator, "onLine", { get: () => !window.__off, configurable: true }); window.__off = true; window.dispatchEvent(new Event("offline")); });
  await expect(row).not.toHaveAttribute("role", "link");
  await network(true);
  await page.evaluate(() => { window.__off = false; window.dispatchEvent(new Event("online")); });
  await expect(row).toHaveAttribute("role", "link");
  // Without signal a tap goes where the card goes.
  await page.evaluate(() => { window.__off = true; window.open = () => { location.hash = "opened-yr"; }; window.dispatchEvent(new Event("offline")); });
  await page.locator("#wx-today .wx-ic").click();
  await expect(page).not.toHaveURL(/studio\.html/);
});

for (const [tz, name, url] of [
  ["Pacific/Auckland", "MetService", /^https:\/\/www\.metservice\.com\/warnings\/home$/],
  ["America/New_York", "National Weather Service", /^https:\/\/forecast\.weather\.gov\/MapClick\.php\?lat=44\.\d{3}&lon=-72\.\d{3}$/],
  ["America/Vancouver", "Environment Canada", /^https:\/\/weather\.gc\.ca\/en\/location\/index\.html\?coords=44\.\d{3}%2C-72\.\d{3}$/],
  ["Asia/Dushanbe", "WMO world warnings", /^https:\/\/severeweather\.wmo\.int\/$/],
  ["Europe/Oslo", "Yr", /^https:\/\/www\.yr\.no\/en\/weather-warnings$/],
]) {
  test(`local weather service: ${tz}`, async ({ page, context }) => {
    await context.route(/api\.open-meteo\.com/, (route) => {
      const w = openMeteo(new URL(route.request().url()));
      for (const x of [w].flat()) x.timezone = tz;
      return route.fulfill({ json: w, headers: { "Access-Control-Allow-Origin": "*" } });
    });
    await open(page, await seedRide());
    await expect(page.locator("#wx-tomorrow")).toContainText("Afternoon");
    const local = page.locator(".wx-local");
    await expect(local).toHaveText([0, 1].map(() => `For severe weather info: ${name}`));
    await local.first().click();
    await local.last().click();
    const got = await opened(page);
    expect(got).toHaveLength(2);
    for (const u of got) expect(u).toMatch(url);
    await page.evaluate(() => { Object.defineProperty(navigator, "onLine", { get: () => false, configurable: true }); window.dispatchEvent(new Event("offline")); });
    await expect(local.first()).toBeHidden();
  });
}
