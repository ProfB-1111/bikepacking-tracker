// Studio home opens from what's saved on the phone, then changes only what's new.
import { test, expect, SITE, REPO, KIT, WORKER, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";
import { tinyMap } from "../lib/tiny-map.mjs";
import fs from "node:fs";
import path from "node:path";

test.skip(!fs.readFileSync(path.join(REPO, "site/js/studio-home.js"), "utf8").includes("savedOnly"), "this copy's Studio doesn't open from its saved copy yet");
test.use({ who: "rider", hour: 15 });

const STUDIO = SITE + "studio.html";
const net = (page) => page.locator("#net");
const cards = (page) => page.locator("#cards");
async function openOnce(page) {
  await page.goto(STUDIO);
  await expect(net(page)).toContainText("Online");
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
  await expect(page.locator("#wx-today")).toContainText("°F");
  await page.waitForTimeout(300); // the answers are saved
}
// Every request to the Worker, as method-less paths.
const asked = (page) => { const l = []; page.on("request", (r) => { if (/workers\.dev/.test(r.url())) { const u = new URL(r.url()); l.push(u.pathname); } }); return l; };
// The route maps, as the Worker sends them: in pieces, with an ETag.
async function serveMaps(context, log, state) {
  await context.route(/\/tiles\/.*\.pmtiles/, async (route) => {
    if (log.offline || log.weak) return route.fallback();
    const m = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range || "");
    const b = tinyMap(), a = m ? +m[1] : 0, z = m ? Math.min(+m[2], b.length - 1) : b.length - 1;
    state.asked.push(m?.[0]);
    return route.fulfill({ status: m ? 206 : 200, body: b.subarray(a, z + 1), headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Range", "Access-Control-Expose-Headers": "ETag", ETag: state.etag } });
  });
}

test("weak signal: the saved ride and forecast show at once, marked as saved", async ({ page, network }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page);
  const before = await cards(page).locator(".stats").first().innerText();
  await network("weak");
  const t0 = Date.now();
  await page.goto(STUDIO, { waitUntil: "commit" });
  await expect(page.locator("#ride-name")).toHaveText(ride.name);
  await expect(cards(page)).toContainText("Today at a glance");
  expect(Date.now() - t0).toBeLessThan(3000);
  await expect(net(page)).toHaveText(/^Saved at \d+:\d\d [AP]M · checking for news$/);
  await expect(page.locator("#wx-today")).toContainText(/Forecast as of .*updating/);
  expect(await cards(page).locator(".stats").first().innerText()).toBe(before);
  await expect(net(page)).toContainText(/Offline · saved data from/, { timeout: 20_000 });
  await expect(cards(page)).toContainText("Today at a glance");
});

test("a new position arrives behind the saved ride; routes aren't downloaded again", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page);
  const before = await cards(page).locator(".stats").first().innerText();
  await mock.later(120); // past the Worker's own short memory
  const c = ride.line[24];
  await mock.pings([...ride.pings, { t: new Date(Date.now() - 60e3).toISOString(), lon: c[0], lat: c[1], ele: c[2] }]);
  const list = asked(page);
  await page.reload();
  await expect(net(page)).toContainText("Online");
  await expect.poll(() => cards(page).locator(".stats").first().innerText()).not.toBe(before);
  expect(list.some((p) => p.endsWith("/track"))).toBe(true);
  expect(list.filter((p) => p.includes("/routes/"))).toEqual([]);
});

test("a changed route is downloaded again, and only the new one is kept", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page);
  await mock.admin("PUT", `/admin/rides/${ride.id}/routes/main?name=Main%20route&role=main&file=main.gpx`, { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ride.line.slice(0, 30) } }] });
  const list = asked(page);
  await page.reload();
  await expect(net(page)).toContainText("Online");
  expect(list.filter((p) => p.endsWith("/routes/main")).length).toBe(1);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open("studio-data-v1")).keys()).filter((r) => r.url.includes("/routes/main")).length)).toBe(1);
});

test("typing a thought isn't interrupted when the news arrives", async ({ page, context }) => {
  const ride = await seedRide({ kind: "live" });
  await openOnce(page);
  const box = page.locator("#cards textarea");
  await expect(box).toBeVisible();
  await page.waitForTimeout(300);
  let let_go; const held = new Promise((ok) => (let_go = ok));
  await context.route(/\/track$/, async (route) => { await held; return route.fallback(); });
  const c = ride.line[24];
  await mock.later(120);
  await mock.pings([...ride.pings, { t: new Date(Date.now() - 60e3).toISOString(), lon: c[0], lat: c[1], ele: c[2] }]);
  await page.reload();
  await expect(net(page)).toContainText("checking for news");
  await box.click();
  await box.pressSequentially("Hello ");
  let_go();
  await expect(net(page)).toContainText("Online");
  await page.keyboard.type("there");
  await expect(box).toHaveValue("Hello there");
  await expect(box).toBeFocused();
});

test("little maps: drawn from the phone the second time, not redrawn when nothing changed", async ({ page, context, log }) => {
  await seedRide({ kind: "live" });
  const state = { asked: [], etag: '"one"' };
  await serveMaps(context, log, state);
  await openOnce(page);
  await expect(page.locator(".minimap.has-map").first()).toBeVisible({ timeout: 20_000 });
  expect(state.asked.length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  state.asked.length = 0;
  await page.reload();
  await expect(page.locator(".minimap.has-map").first()).toBeVisible({ timeout: 20_000 });
  await expect(net(page)).toContainText("Online");
  const boxes = await page.locator("[data-minimap]").count();
  await expect(page.locator(".minimap.has-map")).toHaveCount(boxes);
  expect(await page.locator(".minimap .mm").count()).toBe(boxes);
  expect(state.asked).toEqual([]);
});

test("little maps: a map built again replaces the kept pieces within a day", async ({ page, context, log }) => {
  await seedRide({ kind: "live" });
  const state = { asked: [], etag: '"one"' };
  await serveMaps(context, log, state);
  await openOnce(page);
  await expect(page.locator(".minimap.has-map").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await page.evaluate(async () => { // as if kept two days ago
    const c = await caches.open("studio-maps-v1");
    for (const r of await c.keys()) { const x = await c.match(r); await c.put(r, new Response(await x.arrayBuffer(), { headers: { "x-etag": x.headers.get("x-etag"), "x-saved-at": String(Date.now() - 2 * 864e5) } })); }
  });
  state.etag = '"two"';
  await page.reload();
  await expect.poll(() => state.asked.includes("bytes=0-0"), { timeout: 20_000 }).toBe(true);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator(".minimap.has-map").first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(async () => { const c = await caches.open("studio-maps-v1"); return [...new Set(await Promise.all((await c.keys()).map(async (r) => (await c.match(r)).headers.get("x-etag"))))]; })).toEqual(['"two"']);
});

test("a newer Ride Studio: the saved page opens, says so, and a tap loads it", async ({ page, context, log }) => {
  await seedRide({ kind: "live" });
  await openOnce(page);
  await expect(page.locator("#studio-new")).toHaveCount(0);
  const html = fs.readFileSync(path.join(REPO, "site/studio.html"), "utf8");
  await context.route(/\/studio\.html/, (route) => (log.offline || log.weak ? route.fallback() : route.fulfill({ body: html.replace(/studio-home\.js\?v=\d+/, "studio-home.js?v=999"), headers: { "Content-Type": "text/html" } })));
  await page.goto(STUDIO);
  expect(await page.locator('script[src*="studio-home.js"]').getAttribute("src")).not.toContain("999");
  await page.locator("#studio-new").click({ timeout: 20_000 });
  await expect(page.locator('script[src*="studio-home.js?v=999"]')).toHaveCount(1);
  await expect(net(page)).toContainText("Online");
  await expect(page.locator("#studio-new")).toHaveText("✅ Ride Studio is up to date");
  await expect(page.locator("#studio-new")).toHaveCount(0, { timeout: 14_000 });
  await page.reload();
  await expect(net(page)).toContainText("Online");
  await page.waitForTimeout(500);
  await expect(page.locator("#studio-new")).toHaveCount(0); // said once
});

test("an update that didn't load says so; one not tapped is confirmed on the next open", async ({ page }) => {
  await seedRide({ kind: "live" });
  await openOnce(page);
  // Tapped, but the same page came back.
  await page.evaluate(() => sessionStorage.setItem("studio.update-tapped", "1"));
  await page.reload();
  await expect(page.locator("#studio-new")).toHaveText("The update couldn't load. Tap here to try again.");
  // Another version ran here last time.
  await page.evaluate(() => { sessionStorage.clear(); localStorage.setItem("studio.files", "older"); });
  await page.goto(STUDIO);
  await expect(page.locator("#studio-new")).toHaveText("✅ Ride Studio is up to date");
});

test("a link to another ride never shows the saved one first", async ({ page }) => {
  await seedRide({ kind: "live", name: "First ride" });
  await openOnce(page);
  const other = await mock.admin("POST", "/admin/rides", { name: "Second ride", startUtc: new Date(Date.now() + 5 * 864e5).toISOString() });
  await page.addInitScript(() => new MutationObserver(() => { const n = document.getElementById("ride-name"); if (n) (window.__names ||= new Set()).add(n.textContent); }).observe(document, { childList: true, subtree: true, characterData: true }));
  await page.goto(`${STUDIO}?ride=${other.id}`);
  await expect(page.locator("#ride-name")).toHaveText("Second ride");
  expect(await page.evaluate(() => [...window.__names])).not.toContain("First ride");
});

test("little maps: squares the map files don't have are filled from the bigger one around them; one readable credit", async ({ page, context, log }) => {
  await seedRide({ kind: "live" });
  const deep = tinyMap(); deep[101] = 4; // says it goes to zoom 4, but holds only the whole world
  await context.route(/\/tiles\/.*\.pmtiles/, (route) => {
    if (log.offline || log.weak) return route.fallback();
    const m = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range || "bytes=0-99999");
    return route.fulfill({ status: 206, body: deep.subarray(+m[1], +m[2] + 1), headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Range", "Access-Control-Expose-Headers": "ETag", ETag: '"deep"' } });
  });
  await openOnce(page);
  await expect(page.locator(".minimap.has-map").first()).toBeVisible({ timeout: 20_000 });
  const map = await page.evaluate(() => { const m = window.__studioMaps.list[0], s = m.getStyle(); return { below: Object.keys(s.sources).filter((k) => k.startsWith("below")), limits: !!m.getSource("protomaps").tileBounds }; });
  expect(map).toEqual({ below: ["below0"], limits: false });
  await expect(page.locator(".minimap.has-map .mm-credit").first()).toHaveText("© OpenStreetMap · Protomaps");
  await expect(page.locator(".minimap .maplibregl-ctrl-attrib")).toHaveCount(0);
});
