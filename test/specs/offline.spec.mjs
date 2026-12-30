// The service workers: Studio home and the planner keep working with no signal;
// other pages fall back to offline.html.
import { test, expect, expectClean, SITE, KIT, mock } from "../lib/site.mjs";
import { seedRide, geo } from "../lib/seed.mjs";
import { NORMAL_FAILS as BASE_FAILS, TRACKER_KNOWN } from "../lib/expected.mjs";
const NORMAL_FAILS = KIT ? BASE_FAILS : [...BASE_FAILS, ...TRACKER_KNOWN];
import fs from "node:fs";

import path from "node:path";
import { REPO } from "../lib/site.mjs";
const read = (rel) => fs.readFileSync(path.join(REPO, "site", rel), "utf8");
const cacheName = (file, v) => new RegExp(`const ${v} = "([^"]+)"`).exec(read(file))[1];

async function swReady(page) {
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
}
const cacheKeys = (page, name) => page.evaluate(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url), name);

test.describe("rider", () => {
  test.use({ who: "rider" });

  test("planner: installs, caches its files, opens with no signal", async ({ page, network, log }) => {
    const ride = await seedRide({ kind: "live" });
    await page.goto(SITE + "plan/index.html");
    await expect(page.locator("#ride")).toContainText(ride.name);
    await swReady(page);
    const app = cacheName("plan/sw.js", "APP_CACHE");
    // Everything the page loads from this site is kept, under the address it's loaded by.
    const loads = await page.evaluate(() => [...document.querySelectorAll("script[src], link[href]")].map((e) => e.src || e.href).filter((u) => u.startsWith(location.origin)));
    const kept = await cacheKeys(page, app);
    expect(loads.filter((u) => !kept.includes(u)), "loaded by the planner but not kept").toEqual([]);
    const lib = await cacheKeys(page, "plan-lib-v1");
    expect(lib.some((u) => u.includes("maplibre-gl.js")), "map library cached").toBe(true);

    await network(false);
    await page.reload();
    await expect(page.locator("#ride")).toContainText(ride.name);
    await expect(page.locator("#net")).toContainText(/offline/i);
    await network(true);
    expect(log.errors).toEqual([]);
  });

  test("Studio home: opens with no signal and shows the saved ride", async ({ page, network }) => {
    const ride = await seedRide({ kind: "live" });
    await page.goto(SITE + "studio.html");
    await expect(page.locator("#cards")).toContainText("Today at a glance");
    await swReady(page);
    const app = cacheName("sw-app.js", "CACHE");
    await expect.poll(async () => (await cacheKeys(page, app)).some((u) => /\/studio-home\.js(\?|$)/.test(u))).toBe(true);

    await network(false);
    await page.reload();
    await expect(page.locator("#ride-name")).toHaveText(ride.name);
    await expect(page.locator("#net")).toContainText(/offline|saved|no signal/i);
    await network(true);
  });

  // The phone is where a loop starts and ends; the ride so far says which it is.
  for (const [name, share, pct] of [["just setting off", 0, "0%"], ["riding the last of it", 0.8, "100%"]])
    test(`Studio home: no signal at a loop's start and finish, ${name}`, async ({ page, network, context }) => {
      const loop = Array.from({ length: 121 }, (_, i) => { const a = (i / 120) * 2 * Math.PI; return [+(-72.7 + 0.12 * Math.sin(a)).toFixed(5), +(44.2 + 0.086 * (1 - Math.cos(a))).toFixed(5), 400]; });
      const ride = await seedRide({ kind: "live", pings: false });
      await mock.admin("PUT", `/admin/rides/${ride.id}/routes/main?name=Main%20route&role=main&file=main.gpx`, geo(loop));
      const n = Math.round(120 * share) + 1;
      await mock.pings(loop.slice(0, n).map((c, i) => ({ t: new Date(Date.now() - (n - i) * 60e3).toISOString(), lon: c[0], lat: c[1] })));
      await context.grantPermissions(["geolocation"]);
      await context.setGeolocation({ longitude: loop[0][0], latitude: loop[0][1] });
      await page.goto(SITE + "studio.html");
      await expect(page.locator("#cards")).toContainText("Ride at a glance");
      await swReady(page);
      await network(false);
      await page.reload();
      await expect(page.locator(".hero svg text").first()).toHaveText(pct);
      await network(true);
    });

  test("Studio home: reloads by itself when the signal comes back", async ({ page, network }) => {
    test.setTimeout(60_000);
    await seedRide({ kind: "live" });
    await page.goto(SITE + "studio.html");
    await expect(page.locator("#net")).toContainText("Online");
    await swReady(page);
    await network(false);
    await page.reload();
    await expect(page.locator("#net")).toContainText(/offline/i);
    await network(true); // fires "online"; Studio checks again after about 8 s
    await expect(page.locator("#net")).toContainText("Online", { timeout: 25_000 });
  });

  test("other pages with no signal: the offline page, pointing to the planner", async ({ page, network }) => {
    await seedRide();
    await page.goto(SITE + "index.html");
    await swReady(page);
    await network(false);
    await page.goto(SITE + "go.html");
    await expect(page.locator("a[href*='plan']").first()).toBeVisible();
    await network(true);
  });
});

test("cache names and ?v= tags: every versioned file a page loads exists", async ({}) => {
  // Static check, no browser: catches a renamed script left in a page or a service worker.
  const files = ["index.html", "studio.html", "album.html", "routes.html", "admin.html", "go.html", "offline.html", "plan/index.html"];
  const missing = [];
  for (const f of files) {
    const dir = f.includes("/") ? f.slice(0, f.lastIndexOf("/") + 1) : "";
    for (const [, src] of read(f).matchAll(/(?:src|href)="([^"#:]+?)(?:\?v=[^"]*)?"/g)) {
      if (/^(https?:|mailto:|\/\/)/.test(src) || src.endsWith("/") || !/\.(js|css|webmanifest|png|svg|html)$/.test(src)) continue;
      const rel = new URL(src, `https://x/site/${dir}`).pathname.replace(/^\/site\//, "");
      if (!fs.existsSync(path.join(REPO, "site", rel))) missing.push(`${f} → ${src}`);
    }
  }
  expect(missing).toEqual([]);
  expect(cacheName("sw-app.js", "CACHE")).toMatch(/^rs-app-v\d+$/);
  expect(cacheName("plan/sw.js", "APP_CACHE")).toMatch(/^plan-app-v\d+$/);
});
