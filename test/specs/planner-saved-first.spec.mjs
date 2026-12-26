// The planner opens from what's saved on the phone, without waiting for the
// network, then updates itself (Evan, 2026-12-26, ride-studio issue 27).
import { test, expect, SITE, REPO, KIT, WORKER, MOCK, mock } from "../lib/site.mjs";
import { seedRide, routeLine, geo } from "../lib/seed.mjs";
import { tinyMap } from "../lib/tiny-map.mjs";
import fs from "node:fs";
import path from "node:path";

const PLAN = SITE + "plan/index.html";

// The kit reads its Google key from the Worker's /config; the mock Worker has none.
test.beforeEach(async ({ context, log }) => {
  if (!KIT) return;
  await context.route(`${WORKER}/config`, async (route) => {
    if (log.offline || log.weak) return route.fallback();
    const cfg = await (await fetch(`${MOCK}/config`)).json();
    return route.fulfill({ body: JSON.stringify({ ...cfg, googleMapsKey: "test-key" }), headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
  });
});
const routes = (page) => page.evaluate(() => window.__plan?.routes?.length || 0);
const totalKm = (page) => page.evaluate(() => (window.__plan.routes[0]?.totalM || 0) / 1000);
// Which map is showing: "google", "saved" (map files) or "none".
const mapShown = (page) => page.evaluate(() => {
  const src = window.__plan?.map?.getStyle()?.sources || {};
  return src.google ? "google" : src.protomaps ? "saved" : "none";
});

// Open the planner once with signal, so everything is kept; with the main route's map saved.
async function openOnce(page, ride, { withMap = true } = {}) {
  await page.goto(PLAN);
  await expect(page.locator("#ride")).toContainText(ride.name);
  await expect.poll(() => routes(page)).toBeGreaterThan(1);
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
  await expect.poll(() => mapShown(page)).toBe("google");
  if (!withMap) return;
  await page.evaluate(async ({ id, bytes }) => {
    const c = await caches.open("plan-data-v1");
    const api = window.__plan.api;
    const repo = window.TRACKER_SETTINGS ? "testrider/ride-studio/" : "";
    await c.put(`${api}/tiles/${repo}${id}--main.pmtiles`, new Response(new Uint8Array(bytes)));
    await c.put(`${api}/tiles/${repo}${id}--main.stored-meta.json`, new Response(JSON.stringify({ bytes: bytes.length, built: "2026-12-01T00:00:00Z" })));
  }, { id: ride.id, bytes: [...tinyMap()] });
}

for (const [signal, name] of [["weak", "weak signal"], [false, "no signal"]]) {
  test(`${name}: ride, routes and the saved map show at once`, async ({ page, network, log }) => {
    const ride = await seedRide({ kind: "live" });
    await openOnce(page, ride);
    await network(signal);
    const t0 = Date.now();
    await page.goto(PLAN, { waitUntil: "commit" });
    await expect.poll(() => routes(page), { timeout: 30_000, intervals: [50] }).toBeGreaterThan(1);
    const tRoutes = Date.now() - t0;
    await expect.poll(() => mapShown(page), { timeout: 40_000, intervals: [50] }).toBe("saved");
    const tMap = Date.now() - t0;
    console.log(`${name}: routes ${tRoutes} ms, map ${tMap} ms`);
    expect(tRoutes, "routes").toBeLessThan(3000);
    expect(tMap, "saved map").toBeLessThan(3500);
    // It works, not just shows: set A and B on the profile.
    const box = await page.locator("#profile").boundingBox();
    await page.locator("#profile").click({ position: { x: box.width * 0.3, y: box.height / 2 } });
    await page.locator("#profile").click({ position: { x: box.width * 0.6, y: box.height / 2 } });
    await expect(page.locator("#stats")).toBeVisible();
    await network(true);
    expect(log.errors).toEqual([]);
  });
}

test("with signal: Google's map takes over from the saved one", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page, ride);
  await page.reload();
  await expect.poll(() => mapShown(page)).toBe("google");
});

test("weak signal turns good: Google's map comes in when the phone reconnects", async ({ page, network }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page, ride);
  await network(false);
  await page.reload();
  await expect.poll(() => mapShown(page)).toBe("saved");
  await network(true);
  await expect.poll(() => mapShown(page)).toBe("google");
});

test("a route changed on the server replaces the saved one, A and B stay", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page, ride);
  const before = await totalKm(page);
  await page.evaluate(() => { window.__plan.a = null; });
  const box = await page.locator("#profile").boundingBox();
  await page.locator("#profile").click({ position: { x: box.width * 0.2, y: box.height / 2 } });
  await page.locator("#profile").click({ position: { x: box.width * 0.4, y: box.height / 2 } });
  const ab = await page.evaluate(() => [window.__plan.a, window.__plan.b]);
  await mock.admin("PUT", `/admin/rides/${ride.id}/routes/main?name=Main%20route&role=main&file=main.gpx`, geo(routeLine(60)));
  await page.reload();
  await expect.poll(() => totalKm(page)).toBeGreaterThan(before * 1.3);
  expect(await page.evaluate(() => [window.__plan.a, window.__plan.b])).toEqual(ab);
});

test("a new ride shows up in the list behind the saved one; a link to it opens it", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page, ride, { withMap: false });
  const other = await seedRide({ kind: "planned", name: "Spring tour" });
  await page.reload();
  await expect(page.locator("#ride")).toContainText("Spring tour");
  expect(await page.locator("#ride").inputValue()).toBe(ride.id);
  const third = await seedRide({ kind: "planned", name: "Autumn tour" });
  await page.goto(`${PLAN}?ride=${third.id}`);
  await expect.poll(() => page.evaluate(() => window.__plan.ride?.id)).toBe(third.id);
  expect(await page.locator("#ride").inputValue()).toBe(third.id);
  expect(other.id).not.toBe(third.id);
});

test("signal lost halfway through an update: the older, complete ride stays", async ({ page, context, network }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page, ride);
  const before = await totalKm(page);
  await mock.admin("PUT", `/admin/rides/${ride.id}/routes/main?name=Main%20route&role=main&file=main.gpx`, geo(routeLine(60)));
  await context.route(/\/routes\/main\?v=/, (route) => route.abort("internetdisconnected"));
  await page.reload();
  await expect.poll(() => routes(page)).toBeGreaterThan(1);
  await page.waitForTimeout(1500);
  await network(false);
  await page.reload();
  await expect.poll(() => routes(page)).toBeGreaterThan(1);
  expect(await totalKm(page)).toBeCloseTo(before, 1);
});

test("a new planner version: opens the saved one, offers the new one, all files or none", async ({ page, context }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page, ride, { withMap: false });
  await expect(page.locator("#toast")).not.toContainText("update"); // nothing new yet
  // The next version: its page asks for plan.js?v=next. First the script can't be fetched.
  const html = fs.readFileSync(path.join(REPO, "site/plan/index.html"), "utf8").replace(/plan\.js\?v=\d+/, "plan.js?v=next").replace("<title>", "<title>NEXT ");
  let scriptThere = false;
  await context.route(/\/site\/plan\/index\.html/, (route) => route.fulfill({ body: html, headers: { "Content-Type": "text/html" } }));
  await context.route(/plan\.js\?v=next/, (route) => (scriptThere ? route.fallback() : route.abort("internetdisconnected")));
  await page.reload();
  await page.waitForTimeout(5000);
  await page.reload();
  await expect.poll(() => routes(page)).toBeGreaterThan(1);
  await expect(page).not.toHaveTitle(/NEXT/);
  scriptThere = true;
  await expect(page.locator("#toast")).toContainText("The planner has an update", { timeout: 10_000 });
  await page.locator("#toast").click();
  await expect(page).toHaveTitle(/NEXT/);
  await expect.poll(() => routes(page)).toBeGreaterThan(1);
});
