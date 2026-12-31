// Ride at a glance on the live map: the card in place of the day list, its
// calendar in the map's day colours, picking a day, and that day's photos.
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { seedRide, geo } from "../lib/seed.mjs";
import { PNG } from "../lib/fakes.mjs";

const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
const noon = (daysAgo) => { const k = new Date(Date.now() - 5 * 3600e3 - daysAgo * DAY).toISOString().slice(0, 10); return Date.parse(`${k}T12:00:00-05:00`); };
const key = (daysAgo) => iso(noon(daysAgo)).slice(0, 10);
const OFF = "Tracking turned off from device.";
const line = Array.from({ length: 121 }, (_, i) => [+(-72.7 + 0.01 * i).toFixed(5), +(44.2 + 0.03 * Math.sin(i / 7)).toFixed(5), Math.round(500 + 250 * Math.sin(i / 9))]);
const day = (daysAgo, a, b) => line.slice(a, b + 1).map((c, i) => ({ t: iso(noon(daysAgo) + i * 6 * 60e3), lon: c[0], lat: c[1], ele: c[2], ...(i === b - a ? { event: OFF } : {}) }));
const card = (page) => page.locator("#glance .card");
const square = (page, n) => page.locator(`#glance .strip [data-day-key="${key(n)}"]`);
const pressed = (page) => page.locator('#glance [aria-pressed="true"]');

// Six days: ride, ride, rest, ride, ride, and today not started.
async function ride({ plan = true, archive = false, routes = true } = {}) {
  const r = await seedRide({ kind: "live", pings: false });
  await mock.admin("PUT", `/admin/rides/${r.id}/routes/main?name=Main%20route&role=main&file=main.gpx`, geo(line));
  if (!routes) for (const id of ["main", "alt-1"]) await mock.admin("DELETE", `/admin/rides/${r.id}/routes/${id}`);
  await mock.admin("PUT", `/admin/rides/${r.id}`, { startUtc: iso(noon(5) - 3600e3), startDate: key(5), photosFolderId: "folder123456789012345", ...(plan ? { dayPlan: { dist: [15000, 20000], climb: null, rest: 1, weekStart: 1 } } : {}) });
  await mock.pings([...day(5, 0, 18), ...day(4, 18, 34), ...day(2, 34, 55), ...day(1, 55, 72)]);
  if (archive) await mock.admin("POST", `/admin/rides/${r.id}/archive`, { endUtc: iso(Date.now()) });
  return r;
}
// Four photos on the second day, one on the fourth.
test.beforeEach(async ({ context }) => {
  const at = [[4, 10], [4, 30], [4, 50], [4, 70], [2, 20]];
  const files = at.map(([d, min], i) => ({ id: `p${i}`, name: `PXL_${iso(noon(d) + min * 60e3).replace(/[-:Z]/g, "").replace("T", "_")}123.jpg`, mimeType: "image/jpeg", modifiedTime: iso(Date.now()), thumbnailLink: `https://maps.gstatic.com/x${i}=s220` }));
  await context.route("https://www.googleapis.com/drive/v3/files?**", (r) => r.fulfill({ json: { files }, headers: { "Access-Control-Allow-Origin": "*" } }));
  await context.route("https://maps.gstatic.com/x*", (r) => r.fulfill({ ...(process.env.SHOT ? { body: `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220"><rect width="220" height="220" fill="#8fc1e8"/><path d="M0 220V130l60-60 50 45 45-30 65 60v75z" fill="#4c7a52"/><circle cx="170" cy="45" r="18" fill="#fff3b0"/></svg>`, contentType: "image/svg+xml" } : { body: PNG, contentType: "image/png" }), headers: { "Access-Control-Allow-Origin": "*" } }));
});
const shot = async (page, info, name) => {
  if (!process.env.SHOT) return;
  if (process.env.SHOT_CSS) { await page.addStyleTag({ path: process.env.SHOT_CSS }); await page.evaluate(() => document.fonts.load('700 20px "Barlow Condensed"')); }
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${process.env.SHOT}/${name}-${info.project.name}.png`, fullPage: info.project.name === "phone" });
};
const spills = (page) => card(page).evaluate((c) => [...c.querySelectorAll(".body *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline" && !e.closest("svg, #photo-list")).map((e) => e.className || e.tagName));

test("followers see the card, in the map's day colours, with nothing of the rider's own", async ({ page }, info) => {
  await ride();
  await page.goto(SITE);
  await expect(card(page)).toContainText("Ride stats");
  await expect(card(page)).not.toContainText("Ride at a glance");
  await expect(card(page)).toContainText("Highest point");
  await expect(card(page)).toContainText(/Day 6 of about \d+/);
  await expect(card(page)).toContainText("Finish around");
  await expect(card(page)).not.toContainText(/Base Camp|Resting today|your/i);
  await expect(page.locator("#btn-today")).toHaveCount(0);
  await expect(page.locator("#glance .strip .rode")).toHaveCount(4);
  // Each square's colour is its line's colour.
  const same = await page.evaluate(() => [...document.querySelectorAll("#glance .strip .rode")].map((el) => {
    const c = window.tracker.days.find((d) => d.key === el.dataset.dayKey).color;
    const probe = document.createElement("i"); probe.style.color = c; document.body.append(probe);
    const ok = getComputedStyle(el).backgroundColor === getComputedStyle(probe).color && window.tracker.dayLines.some((l) => l.day === el.dataset.dayKey && !l.casing);
    probe.remove(); return ok;
  }));
  expect(same).toEqual([true, true, true, true]);
  await expect(page.locator("#photo-note")).toContainText("5 photos on the map");
  await expect(page.locator(".photo-item")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open the photo album" })).toHaveAttribute("href", /^album\.html\?ride=/);
  expect(await spills(page)).toEqual([]);
  await shot(page, info, "1-riding");
});

test("tap a day: that day on the map and its photos to scroll; tap again for all days", async ({ page }, info) => {
  await ride();
  await page.goto(SITE);
  await expect(page.locator("#photo-note")).toContainText("5 photos");
  await square(page, 4).click();
  await expect(pressed(page)).toHaveAttribute("data-day-key", key(4));
  await expect(page.locator(".photo-item")).toHaveCount(4);
  await expect(page.locator("#photo-note")).toContainText("4 photos on");
  await page.waitForTimeout(900);
  const seen = await page.evaluate((k) => {
    const b = window.tracker.map.getBounds(), r = document.querySelector(".map-wrap").getBoundingClientRect();
    return { all: window.tracker.days.find((d) => d.key === k).pings.every((p) => b.contains({ lat: p.geometry.coordinates[1], lng: p.geometry.coordinates[0] })), top: r.top, h: r.height };
  }, key(4));
  expect(seen.all).toBe(true);
  expect(seen.top).toBeGreaterThan(-seen.h * 0.45); // the map is back on the screen
  await shot(page, info, "2-day-picked");
  // A new position keeps the pick and the photos.
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("tracker:track-updated")));
  await expect(page.locator(".photo-item")).toHaveCount(4);
  await expect(pressed(page)).toHaveCount(1);
  await page.locator(".photo-item").first().click();
  await expect(page.locator(".photo-infowindow")).toBeVisible();
  await square(page, 4).click();
  await expect(pressed(page)).toHaveCount(0);
  await expect(page.locator(".photo-item")).toHaveCount(0);
});

test("a past rest day shows where the last riding day ended, one note at a time", async ({ page }) => {
  await ride();
  await page.goto(SITE);
  await expect(page.locator("#photo-note")).toContainText("5 photos");
  await expect(square(page, 3)).toHaveClass(/rest/);
  await square(page, 3).click();
  await expect(page.locator("#map")).toContainText(/Rest day.*'s ride ended/);
  await page.waitForTimeout(700);
  expect(await page.evaluate(([lon, lat]) => window.tracker.map.getBounds().contains({ lat, lng: lon }), line[34])).toBe(true);
  await square(page, 5).click();
  await expect(page.locator("#map")).not.toContainText("'s ride ended");
});

test("without a daily plan the calendar is still there, without a finish date", async ({ page }) => {
  await ride({ plan: false });
  await page.goto(SITE);
  await expect(page.locator("#glance .strip .rode")).toHaveCount(4);
  await expect(card(page)).not.toContainText(/Finish around|Base Camp/);
});

test("without a route: totals and days, no error", async ({ page }) => {
  await ride({ routes: false });
  await page.goto(SITE);
  await expect(page.locator("#glance .strip .rode")).toHaveCount(4);
  await expect(card(page)).toContainText("mi ridden");
  await expect(card(page)).not.toContainText(/NaN|undefined|to go/);
});

test("finished ride: every day in colour, none missing", async ({ page }, info) => {
  await ride({ archive: true });
  await page.goto(SITE);
  await expect(page.locator("#status-line")).toHaveText("Ride finished");
  await expect(card(page)).toContainText("4 riding days (1 rest)");
  await expect(page.locator("#glance .strip .rode")).toHaveCount(4);
  await expect(page.locator("#glance .strip .rest")).toHaveCount(1);
  await expect(card(page)).not.toContainText(/NaN|undefined|to go/);
  expect(await spills(page)).toEqual([]);
  await square(page, 1).click();
  await expect(page.locator("#photo-note")).toContainText("No photos on");
  await shot(page, info, "3-finished");
});

test("upcoming ride: the plan's totals", async ({ page }) => {
  await seedRide({ kind: "planned" });
  await page.goto(SITE);
  await expect(card(page)).toContainText("planned");
  await expect(card(page)).not.toContainText(/NaN|undefined|Base Camp|your/i);
});

// A 60 km loop back to where it began, ridden in three days (then a rest day).
const LOOP = Array.from({ length: 121 }, (_, i) => { const a = (i / 120) * 2 * Math.PI; return [+(-72.7 + 0.12 * Math.sin(a)).toFixed(5), +(44.2 + 0.086 * (1 - Math.cos(a))).toFixed(5), Math.round(400 + 100 * Math.sin(i / 9))]; });
async function loopRide(extra = []) {
  const r = await ride();
  await mock.admin("PUT", `/admin/rides/${r.id}/routes/main?name=Main%20route&role=main&file=main.gpx`, geo(LOOP));
  const leg = (d, a, b) => LOOP.slice(a, b + 1).map((c, i) => ({ t: iso(noon(d) + i * 6 * 60e3), lon: c[0], lat: c[1], ele: c[2], ...(i === b - a ? { event: OFF } : {}) }));
  await mock.pings([...leg(5, 0, 40), ...leg(4, 40, 80), ...leg(2, 80, 120), ...extra]);
  return r;
}
const inViewMi = async (page) => parseFloat((await page.locator("#profile-stats").textContent()).match(/In view: ([\d.]+)/)[1]);

test("a loop: a picked day's profile is that day only, though the ride's other end is on the map", async ({ page }, info) => {
  await loopRide();
  await page.goto(SITE);
  await expect(page.locator("#photo-note")).toContainText("5 photos");
  for (const n of [5, 2]) {
    await square(page, n).click();
    await page.waitForTimeout(1200);
    const mi = await page.evaluate((k) => {
      const t = window.tracker, b = t.map.getBounds(), d = t.days.find((x) => x.key === k);
      const others = t.days.ridden.some((p) => p.key !== k && b.contains({ lat: p.c[1], lng: p.c[0] }));
      return { day: d.meters / 1609.344, others };
    }, key(n));
    expect(mi.others).toBe(true); // the case that went wrong
    expect(Math.abs((await inViewMi(page)) - mi.day)).toBeLessThan(0.6);
  }
  await shot(page, info, "4-loop-day");
  // Close in on where the loop's ends meet, no day picked: one end, not all of it.
  await page.locator("#profile-clear").click();
  await page.evaluate(([lng, lat]) => { const b = new google.maps.LatLngBounds(); b.extend({ lat: lat - 0.01, lng: lng - 0.02 }); b.extend({ lat: lat + 0.01, lng: lng + 0.02 }); window.tracker.map.fitBounds(b); }, LOOP[0]);
  await expect.poll(() => inViewMi(page)).toBeLessThan(10);
  // And the whole route shows it all.
  await page.locator("#btn-fit-route").evaluate((b) => b.click());
  await expect.poll(() => inViewMi(page)).toBeGreaterThan(35);
});

// ---------- a route that ends where it starts ----------
const ringPct = async (page) => parseInt(await card(page).locator(".hero svg text").textContent(), 10);
const aheadMi = (page) => page.evaluate(() => { const t = window.tracker, on = t.trackData.features.map((f) => f.properties.routeMeters).filter((m) => m != null); return { here: on.at(-1) / 1609.344, all: t.days.route.totalM / 1609.344 }; });
// Pings along any line, 6 min apart, the last one tracking off.
const along = (d, pts, off = true) => pts.map((c, i) => ({ t: iso(noon(d) + i * 6 * 60e3), lon: c[0], lat: c[1], ele: c[2], ...(off && i === pts.length - 1 ? { event: OFF } : {}) }));
async function onRoute(route, pings) {
  const r = await ride();
  await mock.admin("PUT", `/admin/rides/${r.id}/routes/main?name=Main%20route&role=main&file=main.gpx`, geo(route));
  await mock.pings(pings);
  return r;
}

test("a loop ridden to its start again is 100%, on the map and in Studio", async ({ page }, info) => {
  const r = await loopRide();
  await page.goto(SITE);
  await expect(card(page)).toContainText("ridden");
  expect(await ringPct(page)).toBe(100);
  await shot(page, info, "5-loop-done");
  // The last stretch counts as ridden along the route too.
  const last = await page.evaluate(() => { const d = window.tracker.days; return Math.max(...d.at(-1).ranges.map((x) => Math.max(x.from, x.to))) / d.route.totalM; });
  expect(last).toBeGreaterThan(0.999);
  await page.goto(SITE + "studio.html");
  await expect(page.locator(".hero svg text").first()).toHaveText("100%");
  // Once it's a finished ride: every mile, no ring, nothing left ahead.
  await mock.admin("POST", `/admin/rides/${r.id}/archive`, { endUtc: iso(Date.now()) });
  await page.goto(`${SITE}?ride=${r.id}`);
  await expect(page.locator("#glance .strip .rode")).toHaveCount(3);
  await expect(card(page).locator(".hero svg[role=img]")).toHaveCount(0);
  await expect(card(page)).toContainText(/37(\.\d)? mi/);
});

for (const [name, n] of [["the first ping", 1], ["a mile in", 4]])
  test(`a loop just begun is near 0%, with the whole way ahead: ${name}`, async ({ page }) => {
    // Set off a few yards before the start: nearer the road the loop comes back on.
    const back = [LOOP[0][0] - 0.0006, LOOP[0][1], 400];
    await onRoute(LOOP, along(0, [back, ...LOOP.slice(1, n)], false).map((p, i) => ({ ...p, t: iso(Date.now() - (n - i) * 6 * 60e3) })));
    await page.goto(SITE);
    await expect(card(page)).toContainText("ridden");
    expect(await ringPct(page)).toBeLessThan(5);
    const { here, all } = await aheadMi(page);
    expect(here).toBeLessThan(2);
    expect(await page.evaluate(() => window.tracker.days.route.totalM)).toBeGreaterThan(55000);
    expect(all - here).toBeGreaterThan(35);
  });

test("out and back on one road: the way back counts on from the turn", async ({ page }) => {
  const out = line.slice(0, 41), route = [...out, ...out.slice(0, -1).reverse()];
  await onRoute(route, [...along(3, route.slice(0, 41)), ...along(1, route.slice(40, 61))]);
  await page.goto(SITE);
  await expect(card(page)).toContainText("ridden");
  expect(Math.abs((await ringPct(page)) - 75)).toBeLessThan(3);
  // Every ping, on a finely drawn road too (a point every 90 m, pings every 180 m past the turn).
  const worst = await page.evaluate(() => {
    const at = (m) => [-72.7 + m / 80000, 44.2 + 0.002 * Math.sin(m / 900)], turn = 9000;
    const road = []; for (let m = 0; m <= 2 * turn; m += 90) road.push(at(m > turn ? 2 * turn - m : m));
    const pings = []; for (let m = 0; m <= 2 * turn; m += 180) pings.push({ geometry: { type: "Point", coordinates: at(m > turn ? 2 * turn - m : m) }, properties: { timestamp: new Date(1.76e12 + m * 240).toISOString(), tz: "UTC" }, m });
    const days = window.Progress.build(pings, [{ geometry: { type: "LineString", coordinates: road } }], (p) => [p], []);
    return Math.max(...pings.map((p) => Math.abs(p.properties.routeMeters / days.route.totalM - p.m / (2 * turn))));
  });
  expect(worst).toBeLessThan(0.02);
});

test("a loop ridden the other way round goes down from the finish, as before", async ({ page }) => {
  await onRoute(LOOP, along(1, LOOP.slice(60).reverse()));
  await page.goto(SITE);
  await expect(card(page)).toContainText("ridden");
  const { here, all } = await aheadMi(page);
  expect(Math.abs(here / all - 0.5)).toBeLessThan(0.03);
});

for (const tracked of [false, true])
  test(`photos taken on a rest day show when it's picked, ${tracked ? "with" : "without"} tracking that day`, async ({ page, context }) => {
    const camp = LOOP[80], extra = tracked ? [0, 60].map((min) => ({ t: iso(noon(3) + min * 60e3), lon: camp[0] + 0.001, lat: camp[1] })) : [];
    const r = await loopRide(extra);
    const names = [30, 90].map((min) => `PXL_${iso(noon(3) + min * 60e3).replace(/[-:Z]/g, "").replace("T", "_")}123.jpg`);
    await context.route("https://www.googleapis.com/drive/v3/files?**", (x) => x.fulfill({ json: { files: names.map((name, i) => ({ id: `r${i}`, name, mimeType: "image/jpeg", modifiedTime: iso(Date.now()), thumbnailLink: `https://maps.gstatic.com/x${i}=s220` })) }, headers: { "Access-Control-Allow-Origin": "*" } }));
    await page.goto(SITE);
    await expect(page.locator("#photo-note")).toContainText("2 photos on the map");
    await expect(square(page, 3)).toHaveClass(/rest/);
    await square(page, 3).click();
    await expect(page.locator(".photo-item")).toHaveCount(2);
    await expect(page.locator("#map")).toContainText("'s ride ended");
    // From Studio's calendar too.
    await page.goto(`${SITE}?ride=${r.id}&rest=${key(3)}`);
    await expect(page.locator(".photo-item")).toHaveCount(2);
    await expect(pressed(page)).toHaveAttribute("data-day-key", key(3));
  });

// ---------- stepping past a picked day's last photo ----------
// Photos: four on the day 4 days ago, one 2 days ago (beforeEach).
const popup = (page) => page.locator(".photo-time").last();
const step = (page, way) => page.getByRole("button", { name: `${way} in time` });

test("album: a picked day's buttons carry on into the next and previous day", async ({ page }) => {
  const r = await ride();
  await page.goto(`${SITE}album.html?ride=${r.id}`);
  const menu = page.locator("#day-select"), count = page.locator("#count");
  await expect(count).toHaveText("5 / 5");
  await menu.selectOption(key(4));
  await expect(count).toHaveText("1 / 4");
  await expect(step(page, "Backward")).toBeDisabled(); // the ride's first photo
  for (let i = 0; i < 3; i++) await step(page, "Forward").click();
  await expect(count).toHaveText("4 / 4");
  const before = await page.locator("#pf-title").textContent();
  await step(page, "Forward").click();
  await expect(menu).toHaveValue(key(2));
  await expect(count).toHaveText("1 / 1");
  await expect(page.locator("#pf-title")).not.toHaveText(before);
  await expect(page).toHaveURL(new RegExp(`day=${key(2)}&photo=p4`));
  await expect(step(page, "Forward")).toBeDisabled(); // the last
  await page.keyboard.press("ArrowLeft");
  await expect(menu).toHaveValue(key(4));
  await expect(count).toHaveText("4 / 4");
  await expect(page.locator("#pf-title")).toHaveText(before);
  // All days stays all days.
  await menu.selectOption("");
  await step(page, "Backward").click();
  await expect(menu).toHaveValue("");
  await expect(count).toHaveText("4 / 5");
});

test("map: stepping past a picked day's last photo picks the next day, also after Hide photos", async ({ page }) => {
  await ride();
  await page.goto(SITE);
  await expect(page.locator("#photo-note")).toContainText("5 photos");
  await page.waitForTimeout(700); // the test map drops a move asked for while it is still gliding
  await square(page, 4).click();
  await page.locator(".photo-item").nth(3).click();
  await expect(popup(page)).toContainText("4 / 4");
  await step(page, "Forward").click();
  await expect(pressed(page)).toHaveAttribute("data-day-key", key(2));
  await expect(page.locator(".photo-item")).toHaveCount(1);
  await expect(page.locator(".photo-infowindow")).toHaveCount(1);
  await expect(step(page, "Forward")).toBeDisabled();
  // The map went there, and the pop-up is on it.
  await expect.poll(() => page.evaluate((k) => { const t = window.tracker, b = t.map.getBounds(); return t.days.find((d) => d.key === k).pings.every((f) => b.contains({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] })); }, key(2))).toBe(true);
  await step(page, "Backward").click();
  await expect(pressed(page)).toHaveAttribute("data-day-key", key(4));
  await expect(popup(page)).toContainText("4 / 4");
  // With the icons off: a photo brings them back, and the buttons still cross over.
  await page.locator("#btn-photos").click();
  await expect(page.locator(".photo-infowindow")).toHaveCount(0);
  await page.locator(".photo-item").nth(3).click();
  await expect(page.locator("#btn-photos")).toHaveText("Hide photos");
  await step(page, "Forward").click();
  await expect(pressed(page)).toHaveAttribute("data-day-key", key(2));
  await expect(page.locator(".photo-infowindow")).toBeVisible();
  // No day picked: stays that way.
  await square(page, 2).click();
  await expect(pressed(page)).toHaveCount(0);
  await page.evaluate(() => showPhoto(photosInOrder()[4]));
  await step(page, "Backward").click();
  await expect(popup(page)).toContainText("4 / 5");
  await expect(pressed(page)).toHaveCount(0);
});
