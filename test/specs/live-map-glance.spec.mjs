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
  await expect(card(page)).toContainText("Ride at a glance");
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
