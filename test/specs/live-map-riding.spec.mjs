// The Live map while riding: opens on the rider (today's ride and the route
// ahead), follows new positions until the map is touched, and settles photos
// once the recorded activity arrives. Also the Feedback form's screenshot here.
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { seedRide, geo } from "../lib/seed.mjs";
import { PNG } from "../lib/fakes.mjs";

test.use({ hour: 15 }); // the last hours' riding: all on one day

const KM = 1 / 111.32; // degrees of latitude
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
// A 300 km route due north; a position every 10 minutes, 3 km apart.
const LONG = Array.from({ length: 301 }, (_, i) => [-72.7, +(42 + i * KM).toFixed(5), 200]);

async function longRide({ days = 20, event } = {}) {
  const now = Date.now();
  const ride = await mock.admin("POST", "/admin/rides", { name: "Long one", startUtc: iso(now - 30 * 3600e3), startDate: iso(now - 30 * 3600e3).slice(0, 10), intervalMin: 10 });
  await mock.admin("PUT", `/admin/rides/${ride.id}/routes/main?name=Main&role=main&file=main.gpx`, geo(LONG));
  const at = (n) => Array.from({ length: n }, (_, i) => ({ t: iso(now - (n - 1 - i) * 10 * 60e3 - 60e3), lon: -72.7, lat: LONG[i * 3][1], ele: 200 }));
  const pings = at(days);
  if (event) pings[pings.length - 1].event = event;
  await mock.pings(pings);
  return { ride, now, at };
}
// Which kilometres of the route the map shows (from its south and north edges).
const shownKm = (page) => page.evaluate(() => {
  const b = window.tracker.map.getBounds();
  const km = [];
  for (let i = 0; i <= 300; i++) if (b.contains({ lat: 42 + i / 111.32, lng: -72.7 })) km.push(i);
  return [km[0], km[km.length - 1]];
});
// The test map drops a move asked for while it is still gliding: let it settle.
const settle = (page) => page.waitForTimeout(700);
const refresh = (page) => page.evaluate(() => refreshLive());

test("riding: opens on today's ride and the route ahead, not the whole route", async ({ page }) => {
  await longRide({ days: 10 }); // rider at km 27
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("Riding");
  await expect.poll(async () => (await shownKm(page))[1]).toBeLessThan(150);
  const [from, to] = await shownKm(page);
  expect(from).toBeLessThanOrEqual(27);
  expect(to).toBeGreaterThanOrEqual(37);
  await settle(page);
  await page.locator("#btn-fit-route").click();
  await expect.poll(async () => (await shownKm(page)).join()).toBe("0,300");
});

test("riding: the map moves along with new positions until it's touched", async ({ page }) => {
  const { at } = await longRide({ days: 5 });
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("Riding");
  await settle(page);
  await mock.pings(at(40)); // now at km 117
  await refresh(page);
  await expect.poll(async () => (await shownKm(page))[1]).toBeGreaterThan(125);
  await settle(page);
  await page.locator("#map").click({ position: { x: 150, y: 60 } });
  const before = await shownKm(page);
  await mock.pings(at(60));
  await refresh(page);
  await settle(page);
  expect(await shownKm(page)).toEqual(before);
});

// Positions on given days: [[hours ago of the last one, first km, last km, tracking off?], …], 3 km / 10 min apart.
// A stretch that would cross midnight where the rider is moves back to before
// it: the map goes by calendar day, so the time of the test run would matter.
const localDay = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const legs = (now, list) => list.flatMap(([ago, a, b, off]) => {
  const n = (b - a) / 3 + 1, long = (n - 1) * 10 * 60e3;
  let end = now - ago * 3600e3;
  while (localDay(end) !== localDay(end - long)) end -= 10 * 60e3;
  return Array.from({ length: n }, (_, i) => ({ t: iso(end - (n - 1 - i) * 10 * 60e3), lon: -72.7, lat: LONG[a + i * 3][1], ele: 200, ...(off && i === n - 1 ? { event: "Tracking turned off from device." } : {}) }));
});
async function expectAround(page, [lo, hi], [min, max]) {
  await expect.poll(async () => (await shownKm(page))[1]).toBeLessThan(max);
  const [from, to] = await shownKm(page);
  expect(from).toBeLessThanOrEqual(lo);
  expect(from).toBeGreaterThanOrEqual(min);
  expect(to).toBeGreaterThanOrEqual(hi);
}

test("at camp overnight: opens on the last day's ride and what's next", async ({ page }) => {
  const { now } = await longRide({ days: 1 });
  await mock.pings(legs(now, [[14, 120, 150, true]]));
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText(/Done riding|Not riding/);
  await expectAround(page, [120, 160], [40, 250]);
});

test("no news since yesterday (tracking never turned off): still the last day's ride", async ({ page }) => {
  const { now } = await longRide({ days: 1 });
  await mock.pings(legs(now, [[15, 120, 150]]));
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("No update for");
  await expectAround(page, [120, 160], [40, 250]);
});

test("a new day just started: the day before stays in view", async ({ page }) => {
  const { now } = await longRide({ days: 1 });
  await mock.pings(legs(now, [[26, 120, 150, true], [0.02, 150, 150]]));
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("Riding");
  await expectAround(page, [120, 160], [40, 250]);
});

for (const kind of ["archived", "planned"]) {
  test(`${kind} ride opened from the Rides page: the full map, also after 30 minutes away`, async ({ page }) => {
    const other = await seedRide({ kind, name: "Other ride" });
    const { now } = await longRide({ days: 1 });
    await mock.pings(legs(now, [[14, 120, 150, true]]));
    await page.goto(SITE);
    await expect(page.locator("#status-line")).toContainText(/Done riding|Not riding/); // the map is ready
    await expectAround(page, [120, 160], [40, 250]); // the active ride: zoomed in
    await page.goto(`${SITE}?ride=${other.id}`); // what a card on the Rides page opens
    await expect(page.locator("#status-line")).toContainText(kind === "archived" ? "Ride finished" : "Starts");
    // Both ends of the route on the map; then hidden for 40 minutes and back.
    const ends = [other.line[0], other.line[other.line.length - 1]];
    const wholeRoute = () => page.evaluate((e) => e.every((c) => window.tracker.map.getBounds().contains({ lat: c[1], lng: c[0] })), ends);
    await expect.poll(wholeRoute).toBe(true);
    const zoom = await page.evaluate(() => window.tracker.map.getZoom());
    await page.evaluate(() => {
      const real = Date.now, show = (hidden) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden }); document.dispatchEvent(new Event("visibilitychange")); };
      show(true);
      Date.now = () => real() + 40 * 60e3;
      show(false);
    });
    await settle(page);
    expect(await wholeRoute()).toBe(true);
    expect(await page.evaluate(() => window.tracker.map.getZoom())).toBe(zoom);
  });
}

test("before the first position: the whole route", async ({ page }) => {
  await longRide({ days: 1 });
  await mock.pings([]);
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("waiting for the first ping");
  await expect.poll(async () => (await shownKm(page)).join()).toBe("0,300");
});

test("riding the route the other way: shows what's ahead of the rider", async ({ page }) => {
  await longRide({ days: 1 });
  const now = Date.now();
  await mock.pings(Array.from({ length: 10 }, (_, i) => ({ t: iso(now - (9 - i) * 10 * 60e3 - 60e3), lon: -72.7, lat: LONG[200 - i * 3][1], ele: 200 })));
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toContainText("Riding");
  await expect.poll(async () => (await shownKm(page))[0]).toBeGreaterThan(50);
  expect((await shownKm(page))[0]).toBeLessThanOrEqual(155); // rider at 173, going down
});

test("photos: exact once the activity is in, even when Drive gives no time", async ({ page, context }) => {
  const now = Date.now();
  const { ride } = await longRide({ days: 1 });
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { photosFolderId: "folder123456789012345" });
  // One old position, then nothing: the photo at -4 h has no position near it.
  await mock.pings([{ t: iso(now - 9 * 3600e3), lon: -72.7, lat: 42, ele: 200 }, { t: iso(now - 60e3), lon: -72.7, lat: LONG[90][1], ele: 200 }]);
  const shot = now - 4 * 3600e3 - (now % 1000);
  const name = `PXL_${iso(shot).replace(/[-:Z]/g, "").replace("T", "_")}123.jpg`;
  await context.route("https://www.googleapis.com/drive/v3/files?**", (r) => r.fulfill({ json: { files: [{ id: "p1", name, mimeType: "image/jpeg", modifiedTime: iso(now), thumbnailLink: "https://maps.gstatic.com/x=s220" }] }, headers: { "Access-Control-Allow-Origin": "*" } }));
  await context.route("https://maps.gstatic.com/**", (r) => r.fulfill({ body: PNG, contentType: "image/png" }));
  await page.goto(SITE);
  await expect(page.locator("#photo-note")).toContainText("1 photo on the map");
  await page.evaluate(() => selectDay(window.tracker.photos[0].dayKey, false));
  const item = page.locator(".photo-item");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("approx. spot");
  expect(await page.evaluate(() => window.tracker.photos[0].utcMs)).toBe(shot); // from its name, not the upload
  // The recorded activity lands while the page is open; no new position comes.
  const points = Array.from({ length: 60 }, (_, i) => [Math.round(shot / 1000) - 1800 + i * 60, -72.65, 42.3 + i * 0.001]);
  await mock.admin("PUT", `/admin/rides/${ride.id}/trail`, { points });
  await refresh(page);
  await expect(item).not.toContainText("approx. spot");
  const p = await page.evaluate(() => window.tracker.photos[0]);
  expect(p.lng).toBeCloseTo(-72.65, 4);
  expect(p.lat).toBeCloseTo(42.33, 3);
});

test("photos: file names, and a long stop in one place counts as known", async ({ page }) => {
  await seedRide();
  await page.goto(SITE);
  const out = await page.evaluate(() => ({
    pxl: timeInName("PXL_20260713_180730123.NIGHT.jpg"),
    img: timeInName("IMG_20260713_180730.jpg"),
    bare: timeInName("20260713_180730.jpg"),
    none: ["IMG_1234.HEIC", "IMG-20260713-WA0001.jpg", "IMG_20261399_180730.jpg", ""].map(timeInName),
    camp: matchPhotoLocation(5 * 3600e3, [{ t: 0, lat: 42, lng: -72 }, { t: 10 * 3600e3, lat: 42.001, lng: -72 }]).approximate,
    moved: matchPhotoLocation(5 * 3600e3, [{ t: 0, lat: 42, lng: -72 }, { t: 10 * 3600e3, lat: 42.1, lng: -72 }]).approximate,
  }));
  expect(out.pxl).toEqual({ utc: true, fields: [2026, 7, 13, 18, 7, 30] });
  expect(out.img).toEqual({ utc: false, fields: [2026, 7, 13, 18, 7, 30] });
  expect(out.bare).toEqual(out.img);
  expect(out.none).toEqual([null, null, null, null]);
  expect(out.camp).toBe(false);
  expect(out.moved).toBe(true);
});

test("photos: a ferry crossing with nothing recorded is approximate, or the photo's own GPS", async ({ page }) => {
  await seedRide();
  await page.goto(SITE);
  const out = await page.evaluate(() => {
    const T = Date.UTC(2026, 11, 25, 0, 0, 0), MIN = 60e3;
    // Recorded up to the Wellington terminal, then again from Picton 3.5 h later.
    const track = [[-10, -41.29, 174.78], [0, -41.28, 174.78], [210, -41.29, 174.0], [220, -41.3, 174.0]].map(([m, lat, lng]) => ({ t: T + m * MIN, lat, lng }));
    const at = (min, extra) => {
      const p = placeFile({ mimeType: "image/jpeg", utcTime: new Date(T + min * MIN).toISOString(), ...extra }, track, ["Pacific/Auckland"]).location;
      return { lat: p.lat, lng: p.lng, approximate: p.approximate };
    };
    return {
      riding: at(-5), boarding: at(3), leaving: at(50), arriving: at(170),
      gps: at(100, { gps: { lat: -41.35, lng: 174.5 } }),
      badGps: at(100, { gps: { lat: -36.8, lng: 174.7 } }),
      noTime: at(100, { approxTime: true, gps: { lat: -41.35, lng: 174.5 } }),
    };
  });
  expect([out.riding, out.boarding, out.leaving, out.arriving].map((p) => p.approximate)).toEqual([false, false, true, true]);
  expect(out.gps).toEqual({ lat: -41.35, lng: 174.5, approximate: false });
  expect(out.badGps.approximate).toBe(true);
  expect(out.badGps.lat).toBeCloseTo(-41.285, 2);
  expect(out.noTime.approximate).toBe(true);
});

test.describe("Feedback on the live map", () => {
  test.use({ who: "rider" });
  test("Screenshot this page works", async ({ page }) => {
    await seedRide();
    await page.addInitScript(() => sessionStorage.setItem("rs.app", "rider"));
    await page.goto(SITE);
    await expect(page.locator("#status-line")).toContainText("Riding");
    await page.locator(".rs-fb-btn").click();
    await page.getByRole("button", { name: "Screenshot this page" }).click();
    await expect(page.locator("dialog.rs-fb .msg")).toContainText(/Maps can come out blank|Couldn't take it/, { timeout: 20000 });
    await expect(page.locator("dialog.rs-fb .msg")).not.toContainText("Couldn't take it");
    await expect(page.locator("dialog.rs-fb .preview img")).toHaveJSProperty("complete", true);
    const src = await page.locator("dialog.rs-fb .preview img").getAttribute("src");
    if (process.env.SHOT_OUT) (await import("node:fs")).writeFileSync(process.env.SHOT_OUT, Buffer.from(await page.evaluate(async (u) => { const b = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ""; b.forEach((x) => (s += String.fromCharCode(x))); return btoa(s); }, src), "base64"));
  });

  // It used to download every photo in the list again, which took most of the time.
  test("Screenshot this page leaves out photos that are off the screen", async ({ page, context }) => {
    const ride = await seedRide();
    await mock.admin("PUT", `/admin/rides/${ride.id}`, { photosFolderId: "folder123456789012345" });
    const files = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, name: `PXL_${iso(Date.now() - (i + 1) * 300e3).replace(/[-:Z]/g, "").replace("T", "_")}123.jpg`, mimeType: "image/jpeg", modifiedTime: iso(Date.now()), thumbnailLink: `https://maps.gstatic.com/x${i}=s220` }));
    await context.route("https://www.googleapis.com/drive/v3/files?**", (r) => r.fulfill({ json: { files }, headers: { "Access-Control-Allow-Origin": "*" } }));
    let asked = new Set();
    await context.route("https://maps.gstatic.com/x*", (r) => { asked.add(r.request().url()); return r.fulfill({ body: PNG, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } }); });
    await page.addInitScript(() => sessionStorage.setItem("rs.app", "rider"));
    await page.goto(SITE);
    await expect(page.locator("#photo-note")).toContainText("30 photos on the map");
    // One day holds them all, whatever the time of the test run.
    await page.evaluate(() => { const k = window.tracker.photos[0].dayKey; window.tracker.photos.forEach((p) => (p.dayKey = k)); selectDay(k, false); });
    await expect(page.locator(".photo-item")).toHaveCount(30);
    const last = page.locator(".photo-item").last();
    const shotOf = async () => {
      asked = new Set();
      await page.evaluate(() => document.querySelector(".rs-fb-btn").click());
      await page.getByRole("button", { name: "Screenshot this page" }).click();
      await expect(page.locator("dialog.rs-fb .msg")).toContainText("Maps can come out blank", { timeout: 20000 });
      await page.locator("dialog.rs-fb [data-cancel]").click();
      return asked.size;
    };
    await page.evaluate(() => scrollTo(0, 0));
    await settle(page);
    const showing = () => page.evaluate(() => [...document.querySelectorAll(".photo-item img, .fav img")].filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > -60 && r.top < innerHeight + 60 && r.right > -60 && r.left < innerWidth + 60; }).length);
    expect(await shotOf()).toBeLessThanOrEqual(await showing());
    // One that does show is in the picture, and the page itself is as it was.
    await last.scrollIntoViewIfNeeded();
    await settle(page);
    const n = await shotOf();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(await showing());
    expect(await page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => Object.hasOwn(e, "cloneNode")).length)).toBe(0);
    expect(await page.locator(".photo-item img[src]").count()).toBe(30);
  });
});
