// Studio home's weather boxes open the live map's weather card.
import fs from "node:fs";
import path from "node:path";
import { test, expect, SITE, REPO, mock } from "../lib/site.mjs";
import { openMeteo } from "../lib/fakes.mjs";
import { seedRide } from "../lib/seed.mjs";

test.skip(!fs.readFileSync(path.join(REPO, "site/js/studio-home.js"), "utf8").includes("WeatherCard"), "this copy's Studio has no weather card yet");
test.use({ who: "rider", hour: 15 });
const plan = { dist: [16000, 24000], climb: null, rest: 1, weekStart: null };
const opened = (page) => page.evaluate(() => window.__opened);
const dlg = (page) => page.locator(".wx-dlg");
async function open(page, ride) {
  if (ride) await mock.admin("PUT", `/admin/rides/${ride.id}`, { dayPlan: plan });
  await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
  await page.goto(SITE + "studio.html");
  await expect(page.locator("#net")).toContainText("Online");
}
const shot = async (page, name) => { if (process.env.PIC) await dlg(page).screenshot({ path: `${process.env.PIC}-${name}-${test.info().project.name}.png` }); };

test("Today: a tap opens the map's weather card; the circle and ? do their own job", async ({ page }) => {
  await seedRide();
  await open(page);
  await expect(page.locator("#wx-today")).toContainText("50°F");
  const url = page.url();
  await page.locator("#wx-today .wx-ic").click();
  await expect(dlg(page)).toBeVisible();
  for (const t of ["Today's weather", "where you last pinged", "Partly cloudy · feels 50°F", "gusts 6 mph", "10% chance this hour", "High 57° · low 39°", "Sunset", "Updated", "Open-Meteo.com"]) await expect(dlg(page)).toContainText(t);
  await expect(dlg(page).locator(".wx-hour")).toHaveCount(24);
  await shot(page, "today");
  await page.getByRole("button", { name: "Close weather" }).click();
  await expect(dlg(page)).toBeHidden();
  await page.locator("#wx-today .wx-row").press("Enter");
  await expect(dlg(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dlg(page)).toBeHidden();
  await page.locator("#wx-today .qa-btn").click();
  await expect(page.locator("#wx-today .qa-pop")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("#btn-wx").click();
  await expect(page.locator("#btn-wx")).not.toHaveClass(/busy/);
  await expect(dlg(page)).toBeHidden();
  expect(page.url()).toBe(url);
});

test("Tomorrow: that day's hours at the start and the end of the day", async ({ page }) => {
  await open(page, await seedRide());
  const box = page.locator("#wx-tomorrow");
  await expect(box).toContainText("Afternoon");
  await box.getByText("Afternoon").click();
  for (const t of ["Tomorrow's weather", "39°–57°F", "Feels like", "gusts 6 mph", "20% chance", "Sunrise", /Morning, mile \d+/, /Afternoon, mile \d+/]) await expect(dlg(page)).toContainText(t);
  await expect(dlg(page).locator(".wx-h-time")).toHaveText(["5 AM", "6 AM", "7 AM", "8 AM", "9 AM", "10 AM", "11 AM", "12 PM", "1 PM", "2 PM", "3 PM", "4 PM", "5 PM", "6 PM", "7 PM", "8 PM", "9 PM", "10 PM", "11 PM"]);
  await shot(page, "tomorrow");
  expect(await dlg(page).evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
});

// Scrolls sideways with the next hour cut off, and leaves everything behind it alone.
async function bandScrolls(page, band) {
  const cut = await band.evaluate((b) => { const r = b.getBoundingClientRect(); return [...b.querySelectorAll(".wx-hour")].some((h) => { const c = h.getBoundingClientRect(); return c.left < r.right - 6 && c.right > r.right + 6; }); });
  expect(cut).toBe(true);
  const behind = () => page.evaluate(() => [scrollX, scrollY, document.documentElement.scrollWidth <= innerWidth]);
  const before = await behind();
  await band.hover();
  await page.mouse.wheel(5000, 0).catch(() => band.evaluate((b) => { b.scrollLeft = 5000; })); // phones have no wheel
  await expect.poll(() => band.evaluate((b) => b.scrollLeft > 0 && Math.abs(b.scrollWidth - b.clientWidth - b.scrollLeft) < 2)).toBe(true);
  await page.mouse.wheel(500, 0).catch(() => {});
  expect(await behind()).toEqual(before);
}

test("the hours scroll sideways in Studio and on the live map", async ({ page }) => {
  await open(page, await seedRide());
  await expect(page.locator("#wx-tomorrow")).toContainText("Afternoon");
  await page.locator("#wx-today .wx-ic").click();
  await bandScrolls(page, dlg(page).locator(".wx-hours").last());
  await shot(page, "scrolled");
  // New data while it's open: the band stays there. Opened again: back at the start.
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("tracker:units-changed")));
  await page.waitForTimeout(500);
  expect(await dlg(page).locator(".wx-hours").last().evaluate((b) => b.scrollLeft)).toBeGreaterThan(100);
  await page.keyboard.press("Escape");
  await page.locator("#wx-today .wx-ic").click();
  expect(await dlg(page).locator(".wx-hours").last().evaluate((b) => b.scrollLeft)).toBe(0);
  await page.keyboard.press("Escape");
  await page.locator("#wx-tomorrow .wx-ic").click();
  await bandScrolls(page, dlg(page).locator(".wx-hours").last());
  await page.goto(SITE + "index.html");
  await page.locator("#weather-pill").click();
  await expect(page.locator("#weather-card .wx-hour")).toHaveCount(24);
  if (process.env.PIC) await page.locator("#weather-card").screenshot({ path: `${process.env.PIC}-map-${test.info().project.name}.png` });
  await bandScrolls(page, page.locator("#weather-card .wx-hours"));
});

// Made-up wind, repeating every three hours: from the NE, from the S, none.
test("each hour shows the wind: an arrow the way it blows and the speed; a forecast saved without it still opens", async ({ page, context }) => {
  let has = true;
  await context.route(/api\.open-meteo\.com/, (route) => {
    const w = openMeteo(new URL(route.request().url()));
    for (const x of [w].flat()) {
      const h = x.hourly;
      if (!h) continue;
      if (has) h.time.forEach((t, i) => { const k = i % 3; h.wind_speed_10m[i] = [32, 16, 0.3][k]; h.wind_direction_10m[i] = [45, 180, 90][k]; });
      else { delete h.wind_speed_10m; delete h.wind_direction_10m; }
    }
    return route.fulfill({ json: w, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await open(page, await seedRide());
  await expect(page.locator("#wx-tomorrow")).toContainText("Afternoon");
  await page.locator("#wx-tomorrow .wx-ic").click();
  const winds = (box) => box.locator(".wx-h-wind").evaluateAll((l) => l.map((w) => [w.title, w.querySelector("svg")?.style.transform || ""]));
  // 5, 6 and 7 AM
  expect((await winds(dlg(page))).slice(0, 3)).toEqual([["No wind", ""], ["Wind 20 mph from NE", "rotate(225deg)"], ["Wind 10 mph from S", "rotate(0deg)"]]);
  expect(await winds(dlg(page))).toHaveLength(19);
  await shot(page, "wind-tomorrow");
  await page.keyboard.press("Escape");
  await page.locator("#wx-today .wx-ic").click();
  expect(await winds(dlg(page))).toHaveLength(24);
  await shot(page, "wind-today");
  await page.goto(SITE + "index.html");
  await page.locator("#weather-pill").click();
  await expect(page.locator("#weather-card .wx-h-wind")).toHaveCount(24);
  if (process.env.PIC) await page.locator("#weather-card").screenshot({ path: `${process.env.PIC}-wind-map-${test.info().project.name}.png` });
  has = false;
  await page.goto(SITE + "studio.html");
  await expect(page.locator("#net")).toContainText("Online");
  await expect(page.locator("#wx-today")).toContainText("50°F");
  await page.waitForTimeout(500);
  await page.locator("#wx-today .wx-ic").click();
  await expect(dlg(page).locator(".wx-hour")).toHaveCount(24);
  await expect(dlg(page).locator(".wx-h-wind")).toHaveCount(0);
});

test("Day 1 of a planned ride: the start day", async ({ page }) => {
  await open(page, await seedRide({ kind: "planned" }));
  await expect(page.locator("#wx-day1")).toContainText("Afternoon");
  await page.locator("#wx-day1").getByText("Morning").click();
  await expect(dlg(page)).toContainText("Day 1's weather");
});

test("no signal: the card still opens, from the saved forecast", async ({ page, network }) => {
  await open(page, await seedRide());
  await expect(page.locator("#wx-tomorrow")).toContainText("Afternoon");
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && !!navigator.serviceWorker.controller);
  await page.waitForTimeout(300); // the forecasts are saved
  await network(false);
  await page.reload();
  await expect(page.locator("#net")).toContainText("Offline");
  await expect(page.locator("#wx-today")).toContainText("Forecast as of");
  await page.locator("#wx-today .wx-ic").click();
  await expect(dlg(page).locator(".wx-hour")).toHaveCount(24);
  await expect(dlg(page)).toContainText("Updated");
  await page.keyboard.press("Escape");
  await expect(page.locator("#wx-tomorrow")).toContainText("Forecast as of");
  await page.locator("#wx-tomorrow .wx-ic").click();
  await expect(dlg(page).locator(".wx-hour")).toHaveCount(19);
});

test("a forecast saved before the card existed: the box shows it, a tap does what the card does", async ({ page, context }) => {
  await context.route(/api\.open-meteo\.com/, (route) => {
    const w = openMeteo(new URL(route.request().url()));
    for (const x of [w].flat()) { delete x.current?.apparent_temperature; delete x.hourly?.apparent_temperature; }
    return route.fulfill({ json: w, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await open(page, await seedRide());
  await expect(page.locator("#wx-tomorrow")).toContainText("Afternoon");
  await expect(page.locator(".wx.opens")).toHaveCount(0);
});

for (const [tz, name, url] of [
  ["Pacific/Auckland", "MetService", /^https:\/\/www\.metservice\.com\/warnings\/home$/],
  ["America/New_York", "National Weather Service", /^https:\/\/forecast\.weather\.gov\/MapClick\.php\?lat=44\.\d{3}&lon=-72\.\d{3}$/],
  ["America/Vancouver", "Environment Canada", /^https:\/\/weather\.gc\.ca\/en\/location\/index\.html\?coords=44\.\d{3}%2C-72\.\d{3}$/],
  ["Asia/Dushanbe", "WMO world warnings", /^https:\/\/severeweather\.wmo\.int\/$/],
  ["Europe/Oslo", "MET Norway", /^https:\/\/www\.yr\.no\/en\/weather-warnings$/],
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

// Today, in the forecast's own (Vermont) time: 40° where the rider is, 60° where the day ends.
test.describe("Today moves along the route", () => {
  const local = (context, hh, edit = () => {}) => context.route(/api\.open-meteo\.com/, (route) => {
    const w = [openMeteo(new URL(route.request().url()))].flat();
    w.forEach((x, k) => {
      x.timezone = "America/New_York";
      x.utc_offset_seconds = -18000;
      if (x.current) x.current.time = `${x.daily.time[0]}T${hh}:00`;
      if (x.hourly) x.hourly.temperature_2m = x.hourly.time.map(() => (k ? 15.6 : 4.4));
    });
    edit(w);
    return route.fulfill({ json: w.length > 1 ? w : w[0], headers: { "Access-Control-Allow-Origin": "*" } });
  });
  const times = (page, i) => dlg(page).locator(".wx-hours").nth(i).locator(".wx-h-time").allTextContents();
  const temps = (page, i) => dlg(page).locator(".wx-hours").nth(i).locator(".wx-h-temp").allTextContents();

  test.describe("in the morning", () => {
    test.use({ hour: 9 });
    test("now where the rider is, the afternoon where today's plan ends; the hours change place at 1 PM", async ({ page, context }) => {
      await local(context, "09", (w) => { if (w[1]?.current) w[1].hourly.precipitation_probability[17] = 80; });
      const ride = await seedRide();
      const asks = [];
      page.on("request", (r) => { const u = new URL(r.url()); if (u.host === "api.open-meteo.com" && u.searchParams.has("current")) asks.push(u.searchParams.get("latitude").split(",")); });
      await open(page, ride);
      const box = page.locator("#wx-today");
      await expect(box).toContainText("39°–57°F · partly cloudy");
      await expect(box).toContainText("80% chance of rain");
      await expect(box.locator(".wx-ends > div")).toHaveText([/^Now, mile \d+50°F, W 6 mph$/, /^Afternoon, mile \d+60°F, W 6 mph$/]);
      const mile = await box.locator(".wx-ends span").evaluateAll((l) => l.map((x) => Number(/\d+/.exec(x.textContent)[0])));
      expect(mile[1]).toBeGreaterThan(mile[0]);
      expect(asks.at(-1)).toHaveLength(2);
      expect(Number(asks.at(-1)[0])).toBeCloseTo(ride.line[17][1], 2);
      if (process.env.PIC) await page.locator("#cards > .card").first().screenshot({ path: `${process.env.PIC}-box-${test.info().project.name}.png` });
      await box.locator(".wx-ic").click();
      await expect(dlg(page).locator(".wx-place")).toHaveText([/^Now, mile/, /^Afternoon, mile/]);
      expect(await times(page, 0)).toEqual(["9 AM", "10 AM", "11 AM", "12 PM"]);
      expect((await times(page, 1)).slice(0, 2)).toEqual(["1 PM", "2 PM"]);
      expect(await times(page, 1)).toHaveLength(20);
      expect([...new Set(await temps(page, 0))]).toEqual(["40°"]);
      expect([...new Set(await temps(page, 1))]).toEqual(["60°"]);
      await shot(page, "moves");
    });
    test("no daily plan: the same look, one place", async ({ page, context }) => {
      await local(context, "09");
      await seedRide();
      await open(page);
      const box = page.locator("#wx-today");
      await expect(box.locator(".wx-ends > div")).toHaveText([/^Now, mile \d+50°F/, /^Afternoon, mile \d+40°F/]);
      await box.locator(".wx-ic").click();
      await expect(dlg(page).locator(".wx-hours")).toHaveCount(1);
      await expect(dlg(page).locator(".wx-hour")).toHaveCount(24);
    });
  });

  test("in the afternoon: the evening where the day ends, three hours on; then with no signal", async ({ page, context, network }) => {
    await local(context, "15");
    await open(page, await seedRide());
    const box = page.locator("#wx-today");
    await expect(box.locator(".wx-ends > div")).toHaveText([/^Now, mile \d+50°F/, /^Evening, mile \d+60°F/]);
    await box.locator(".wx-ic").click();
    expect(await times(page, 0)).toEqual(["3 PM", "4 PM", "5 PM"]);
    expect((await times(page, 1))[0]).toBe("6 PM");
    await page.keyboard.press("Escape");
    await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && !!navigator.serviceWorker.controller);
    await page.waitForTimeout(300);
    await network(false);
    await page.reload();
    await expect(page.locator("#net")).toContainText("Offline");
    await expect(box).toContainText("Forecast as of");
    await expect(box.locator(".wx-ends > div")).toHaveText([/^Now, .*40°F/, /^Evening, mile \d+60°F/]);
  });
});
