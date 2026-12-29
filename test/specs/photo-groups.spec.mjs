// Photos close together share one pin with their number on it (live map).
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
const OFF = "Tracking turned off from device.";
const noon = (daysAgo) => Date.parse(`${iso(Date.now() - 5 * 3600e3 - daysAgo * 864e5).slice(0, 10)}T12:00:00-05:00`);
const key = (daysAgo) => iso(noon(daysAgo)).slice(0, 10);
const CAMP = [-72.5, 44.25];
const LON0 = CAMP[0] - 0.4;

// Three days ago: a ride of 41 pings (32 km) to camp. Photos: two along the road, two
// at camp. Then two rest days: 12 photos at camp a few metres apart (one a
// video) and 3 from about 1 km away; 4 at camp.
test.beforeEach(async ({ context }) => {
  const ride = await seedRide({ kind: "live", pings: false });
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { startUtc: iso(noon(3) - 3600e3), startDate: key(3), photosFolderId: "folder123456789012345" });
  await mock.pings(Array.from({ length: 41 }, (_, i) => ({ t: iso(noon(3) + i * 300e3), lon: LON0 + i * 0.01, lat: CAMP[1], ele: 200, ...(i === 40 ? { event: OFF } : {}) })));
  const files = [];
  const add = (t, lng, lat, video) => files.push({ id: `p${files.length}`, name: `PXL_${iso(t).replace(/[-:Z]/g, "").replace("T", "_")}123.${video ? "mp4" : "jpg"}`, mimeType: video ? "video/mp4" : "image/jpeg", modifiedTime: iso(t), thumbnailLink: `https://maps.gstatic.com/x${files.length}=s220`, ...(lng ? { imageMediaMetadata: { location: { latitude: lat, longitude: lng } } } : {}) });
  const min = 60e3;
  add(noon(3) + 25 * min); add(noon(3) + 100 * min); add(noon(3) + 220 * min, ...CAMP); add(noon(3) + 230 * min, ...CAMP);
  for (let i = 0; i < 12; i++) add(noon(2) + i * 10 * min, CAMP[0] + 0.00005 * Math.sin(i), CAMP[1] + 0.00005 * Math.cos(i), i === 3);
  for (let i = 0; i < 3; i++) add(noon(2) + (200 + i * 5) * min, CAMP[0], CAMP[1] + 0.009);
  for (let i = 0; i < 4; i++) add(noon(1) + i * 10 * min, ...CAMP);
  await context.route("https://www.googleapis.com/drive/v3/files?**", (r) => r.fulfill({ json: { files }, headers: { "Access-Control-Allow-Origin": "*" } }));
  await context.route("https://maps.gstatic.com/x*", (r) => {
    const i = Number(/x(\d+)/.exec(r.request().url())[1]);
    r.fulfill({ body: `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="hsl(${i * 47},45%,72%)"/><path d="M0 600V360l220-160 180 120 160-80 240 160v200z" fill="hsl(${i * 47},35%,38%)"/></svg>`, contentType: "image/svg+xml", headers: { "Access-Control-Allow-Origin": "*" } });
  });
});

// Each day's pins, as the numbers on them: { "2026-12-26": [2, 1, 1], … }
const counts = (page) => page.evaluate(() => {
  const out = {};
  window.tracker.photoMarkers.filter((m) => m.map).forEach((m) => {
    const days = new Set(m._group.photos.map((p) => p.dayKey));
    if (days.size > 1) throw new Error("days share a pin");
    (out[[...days][0]] ||= []).push(m._group.photos.length);
  });
  Object.values(out).forEach((l) => l.sort((a, b) => b - a));
  return out;
});
const total = (c) => Object.values(c).flat().reduce((a, b) => a + b, 0);
const zoomTo = async (page, z, at = CAMP) => {
  await page.evaluate(([z, c]) => { followRider = false; window.tracker.map.l.setView([c[1], c[0]], z, { animate: false }); }, [z, at]);
  await page.waitForTimeout(300);
};
const time = (page) => page.locator(".photo-time").last();
const thumbs = (page) => page.locator(".photo-thumb");
const open = async (page) => {
  await page.goto(SITE);
  await expect(page.locator("#photo-note")).toContainText("23 photos on the map");
};
const shot = async (page, info, name) => {
  if (!process.env.SHOT) return;
  await page.waitForTimeout(700);
  await page.locator(".map-wrap").screenshot({ path: `${process.env.SHOT}/${name}-${info.project.name}.png` });
};

test("whole route: one pin a day in the middle of its ride; zooming in splits it, zooming out joins it", async ({ page }, info) => {
  await open(page);
  await page.waitForTimeout(700);
  await page.locator("#btn-fit-route").click();
  await page.waitForTimeout(700);
  await shot(page, info, "1-whole-route");
  const whole = { [key(3)]: [4], [key(2)]: [15], [key(1)]: [4] };
  expect(await counts(page)).toEqual(whole);
  // The riding day's is halfway along it, in the day's colour; the rest days' by the camp.
  const pins = await page.evaluate(() => {
    const l = window.tracker.map.l;
    return window.tracker.photoMarkers.map((m) => ({ lng: m._group.lng, x: l.latLngToContainerPoint([m._group.lat, m._group.lng]).x, camp: l.latLngToContainerPoint([44.25, -72.5]).x, colour: decodeURIComponent(m.o.icon.url).includes(window.tracker.days.find((d) => d.key === m._group.photos[0].dayKey).color) }));
  });
  expect(pins[0].lng).toBeCloseTo(CAMP[0] - 0.2, 1);
  for (const p of pins.slice(1)) expect(Math.abs(p.x - p.camp)).toBeLessThan(45);
  expect(pins.every((p) => p.colour)).toBe(true);
  await zoomTo(page, 5);
  expect(await counts(page)).toEqual(whole);
  await zoomTo(page, 15);
  await shot(page, info, "2-zoomed-in");
  expect(await counts(page)).toEqual({ [key(3)]: [2, 1, 1], [key(2)]: [12, 3], [key(1)]: [4] });
  await zoomTo(page, 17);
  expect(await counts(page)).toEqual({ [key(3)]: [2, 1, 1], [key(2)]: [12, 3], [key(1)]: [4] });
  await zoomTo(page, 5);
  expect(await counts(page)).toEqual(whole);
  // At every zoom each pin can be tapped, though three days' share the camp.
  for (const z of [5, 7, 9, 10, 11, 12, 13, 14, 16]) {
    await zoomTo(page, z);
    const min = await page.evaluate(() => {
      const l = window.tracker.map.l, p = window.tracker.photoMarkers.map((m) => l.latLngToContainerPoint(m.layer.getLatLng()));
      return Math.min(Infinity, ...p.flatMap((a, i) => p.slice(i + 1).map((b) => a.distanceTo(b))));
    });
    expect(min, `zoom ${z}`).toBeGreaterThan(24);
    expect(total(await counts(page))).toBe(23);
  }
});

test("a numbered pin opens on its first photo, with the others to pick from", async ({ page }, info) => {
  await open(page);
  await zoomTo(page, 15);
  await page.locator('#map .leaflet-marker-icon[title^="12 photos"]').click();
  await expect(time(page)).toContainText("1 of 12 here");
  await expect(thumbs(page)).toHaveCount(12);
  await expect(page.locator(".photo-thumb.video")).toHaveCount(1);
  await shot(page, info, "3-popup");
  // Inside the pop-up, and the pop-up inside the map.
  const fits = () => page.evaluate(() => {
    const r = (q) => document.querySelector(q).getBoundingClientRect(), box = r(".photo-infowindow"), row = r(".photo-group"), nav = r(".photo-nav"), map = r("#map"), g = document.querySelector(".photo-group");
    return { inside: row.left >= box.left - 1 && row.right <= box.right + 1 && row.top >= nav.bottom && box.top >= map.top && box.bottom <= map.bottom, scrolls: g.scrollWidth > g.clientWidth };
  });
  await expect.poll(fits).toEqual({ inside: true, scrolls: true }); // the map may still be moving to show it all
  await thumbs(page).nth(9).click();
  await expect(time(page)).toContainText("10 of 12 here");
  await expect(thumbs(page).nth(9)).toHaveAttribute("aria-current", "true");
  await expect.poll(() => page.evaluate(() => { const g = document.querySelector(".photo-group").getBoundingClientRect(), t = document.querySelector(".photo-thumb[aria-current]").getBoundingClientRect(); return t.left >= g.left - 1 && t.right <= g.right + 1; })).toBe(true);
  // Forward in time: through this pin, then on to the next one.
  const forward = page.getByRole("button", { name: "Forward in time" });
  await forward.click();
  await expect(time(page)).toContainText("11 of 12 here");
  await forward.click();
  await expect(time(page)).toContainText("12 of 12 here");
  await forward.click();
  await expect(time(page)).toContainText("1 of 3 here");
  await expect(thumbs(page)).toHaveCount(3);
});

test("the open pop-up keeps its photo through a zoom and a new position", async ({ page }) => {
  await open(page);
  await zoomTo(page, 15);
  await page.evaluate(() => showPhoto(photosInOrder()[17]));
  await expect(time(page)).toContainText("2 of 3 here");
  await page.evaluate(() => { document.querySelector(".photo-stage").dataset.same = "1"; });
  await zoomTo(page, 6);
  await expect(time(page)).toContainText("14 of 15 ·"); // the whole day
  await expect(thumbs(page)).toHaveCount(15);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("tracker:track-updated")));
  await page.waitForTimeout(500);
  await expect(page.locator('.photo-stage[data-same="1"]')).toBeVisible();
  const forward = page.getByRole("button", { name: "Forward in time" });
  await forward.click();
  await expect(time(page)).toContainText("15 of 15 ·");
  await forward.click(); // on into the next day's pin
  await expect(time(page)).toContainText("1 of 4 ·");
  await expect(thumbs(page)).toHaveCount(4);
  // A photo with a pin of its own: no row.
  await zoomTo(page, 15);
  await page.evaluate(() => showPhoto(photosInOrder()[0]));
  await expect(time(page)).toContainText("1 / 23");
  await expect(page.locator(".photo-group")).toBeHidden();
});

test("a picked day fades the other days' pins; Hide photos takes them all off, also after a zoom", async ({ page }) => {
  await open(page);
  await page.evaluate((k) => selectDay(k, false), key(3));
  await zoomTo(page, 5);
  expect(await page.evaluate(() => window.tracker.photoMarkers.map((m) => m.o.opacity))).toEqual([1, 0.45, 0.45]);
  const b = page.locator("#btn-photos");
  await b.evaluate((el) => el.click());
  await zoomTo(page, 15); // new pins from a zoom stay off too
  expect(await counts(page)).toEqual({});
  await b.evaluate((el) => el.click());
  expect(total(await counts(page))).toBe(23);
});
