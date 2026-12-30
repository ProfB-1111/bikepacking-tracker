// Feedback of 2026-12-29: tabs light up when tapped, album on the newest photo,
// both photo arrows in the pop-up, "Needs you" straight to the recorded tracks,
// and the planner's bar leaving a zoomed map and profile alone.
import { test, expect, SITE, WORKER, KIT, ADMIN_PASSWORD, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
const photoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="750"><rect width="1000" height="750" fill="green"/></svg>`;
async function photos(context, ride, n = 3) {
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { photosFolderId: "folder123456789012345" });
  const files = Array.from({ length: n }, (_, i) => {
    const t = Date.now() - (n - i) * 20 * 60e3;
    return { id: `p${i + 1}`, name: `PXL_${iso(t).replace(/[-:Z]/g, "").replace("T", "_")}123.jpg`, mimeType: "image/jpeg", modifiedTime: iso(t), thumbnailLink: "https://maps.gstatic.com/x=s220" };
  });
  await context.route("https://www.googleapis.com/drive/v3/files?**", (r) => r.fulfill({ json: { files }, headers: { "Access-Control-Allow-Origin": "*" } }));
  await context.route("https://maps.gstatic.com/**", (r) => r.fulfill({ body: photoSvg, contentType: "image/svg+xml" }));
}

test.use({ hour: 15 }); // photos of the last hour: all on one day

test.describe("tabs", () => {
  test.use({ standalone: true, who: "rider" });
  test("a tapped tab lights up before its page has loaded", async ({ page, context }) => {
    await seedRide();
    await page.goto(SITE + "studio.html");
    const tab = (name) => page.locator(".rs-tabs a").filter({ hasText: name });
    await expect(tab("Studio")).toHaveAttribute("aria-current", "page");
    await context.route("**/site/go.html*", () => {}); // a connection that never answers
    // Read in the same breath as the tap: the page is still the old one.
    const lit = await page.evaluate(() => {
      const [studio, go] = ["Studio", "Go"].map((t) => [...document.querySelectorAll(".rs-tabs a")].find((a) => a.textContent.trim() === t));
      go.click();
      return { studio: studio.getAttribute("aria-current"), go: go.getAttribute("aria-current"), going: go.classList.contains("going") };
    });
    expect(lit).toEqual({ studio: null, go: "page", going: true });
  });
});

test("album opens on the newest photo; a linked photo still opens itself", async ({ page, context }) => {
  const ride = await seedRide();
  await photos(context, ride);
  await page.goto(SITE + `album.html?ride=${ride.id}`);
  await expect(page.locator("#count")).toHaveText("3 / 3");
  // The buttons say which way in time they go, and do.
  const when = () => page.evaluate(() => document.getElementById("when").textContent);
  const back = page.getByRole("button", { name: "Backward in time" }), forward = page.getByRole("button", { name: "Forward in time" });
  await expect(forward).toBeDisabled();
  const newest = await when();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${page.viewportSize().width}.png` });
  await back.click();
  await expect(page.locator("#count")).toHaveText("2 / 3");
  expect(await when()).not.toBe(newest);
  await forward.click();
  await expect(page.locator("#count")).toHaveText("3 / 3");
  expect(await when()).toBe(newest);
  await page.goto(SITE + `album.html?ride=${ride.id}&photo=p2`);
  await expect(page.locator("#count")).toHaveText("2 / 3");
});

test("photo pop-up: narrower than Google allows, both arrows inside it", async ({ page, context }) => {
  const ride = await seedRide();
  await photos(context, ride);
  await page.goto(SITE);
  await expect(page.locator("#photo-note")).toContainText("3 photos on the map");
  await expect(page.locator(".photo-item")).toHaveCount(0);
  await page.evaluate(() => showPhoto(window.tracker.photos[1]));
  const box = page.locator(".photo-infowindow");
  await expect(box).toBeVisible();
  // All in one go: the pop-up may still be growing into place.
  const r = await page.evaluate(() => {
    const at = (q) => { const b = document.querySelector(q).getBoundingClientRect(); return { l: b.left, r: b.right }; };
    return { map: document.getElementById("map").clientWidth, width: document.querySelector(".photo-infowindow").offsetWidth, box: at(".photo-infowindow"), sides: [at(".photo-side.prev"), at(".photo-side.next")] };
  });
  expect(r.width).toBeLessThanOrEqual(r.map - 138);
  for (const s of r.sides) {
    expect(s.r).toBeGreaterThan(s.l);
    expect(s.l).toBeGreaterThanOrEqual(r.box.l - 1);
    expect(s.r).toBeLessThanOrEqual(r.box.r + 1);
  }
  expect(r.sides[0].r).toBeLessThanOrEqual(r.sides[1].l); // side by side, not over each other
  const count = () => page.evaluate(() => /(\d+) (?:\/|of) 3/.exec(document.querySelector(".photo-time").textContent)[1]);
  expect(await count()).toBe("2");
  await page.getByRole("button", { name: "Forward in time" }).click();
  await expect.poll(count).toBe("3");
  await expect(page.getByRole("button", { name: "Forward in time" })).toBeDisabled();
  await page.getByRole("button", { name: "Backward in time" }).click();
  await expect.poll(count).toBe("2");
});

test("Needs you: a waiting ride links to its recorded tracks in Base Camp", async ({ page, context }) => {
  const ride = await seedRide();
  await context.route(`**/admin/autotrack`, (r) => (r.request().method() === "GET" ? r.fulfill({ json: { garmin: { label: "Garmin Connect", connected: true, log: [], unmatched: [], pending: [{ id: "a1", ride: ride.id, name: "Day 1", departed: iso(Date.now()) }] } }, headers: { "Access-Control-Allow-Origin": "*" } }) : r.fallback()));
  await page.addInitScript((pw) => localStorage.setItem("admin.pw", pw), ADMIN_PASSWORD);
  await page.goto(SITE + "studio.html");
  const link = page.locator("#needs a").first();
  await expect(link).toContainText("Add it");
  const card = await page.locator("#needs").boundingBox(), act = await link.locator("b").boundingBox();
  expect(act.x + act.width).toBeLessThanOrEqual(card.x + card.width);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`admin\\.html\\?to=tracks#ride=${ride.id}$`));
  await expect(page.locator("#tracks")).toBeInViewport();
});

test("planner: the bar leaves a zoomed and moved map and profile alone", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  const prof = page.locator("#profile");
  await expect.poll(() => page.evaluate(() => window.__plan.routes.length)).toBeGreaterThan(0);
  const pb = await prof.boundingBox();
  await prof.click({ position: { x: pb.width * 0.2, y: pb.height / 2 } });
  await prof.click({ position: { x: pb.width * 0.8, y: pb.height / 2 } });
  await expect.poll(() => page.evaluate(() => window.__plan.b != null)).toBe(true);
  await page.locator("#btn-fit").click();
  await page.waitForTimeout(900);
  await page.locator("#pf-in").click(); // zooms the profile, and the map with it
  await page.waitForTimeout(900);
  const state = () => page.evaluate(() => { const S = window.__plan, c = S.map.getCenter(); return { z: S.map.getZoom(), lng: c.lng, lat: c.lat, v0: S.view?.[0], v1: S.view?.[1] }; });
  const before = await state();
  expect(before.v0).toBeGreaterThan(0);
  for (const dy of [-90, 120]) {
    const bar = await page.locator("#split").boundingBox();
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2 + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    const after = await state();
    for (const k of Object.keys(before)) expect(after[k], k).toBeCloseTo(before[k], 4);
  }
});

test("Hide photos takes the pins off the map until a photo is opened", async ({ page, context }) => {
  const ride = await seedRide();
  await page.goto(SITE);
  await expect(page.locator("#profile-stats")).toContainText("In view");
  await expect(page.locator("#btn-photos")).toBeHidden(); // no photos, no button
  await photos(context, ride);
  await page.reload();
  const b = page.locator("#btn-photos");
  await expect(b).toBeVisible();
  await expect(b).toHaveText("Hide photos");
  const pins = () => page.evaluate(() => window.tracker.photoMarkers.filter((m) => m.map).reduce((n, m) => n + m._group.photos.length, 0));
  const tap = () => b.evaluate((el) => el.click()); // the test map's lines can sit over the button
  expect(await pins()).toBe(3);
  await page.evaluate(() => showPhoto(window.tracker.photos[1]));
  await expect(page.locator(".photo-infowindow")).toBeVisible();
  await tap();
  await expect(b).toHaveText("Show photos");
  await expect(page.locator(".photo-infowindow")).toHaveCount(0);
  expect(await pins()).toBe(0);
  // Picking a day or a new position keeps them hidden.
  await page.evaluate(() => { selectDay(window.tracker.photos[0].dayKey, false); document.dispatchEvent(new CustomEvent("tracker:track-updated")); });
  await expect(page.locator(".photo-item").first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(await pins()).toBe(0);
  await tap();
  expect(await pins()).toBe(3);
  await tap();
  await page.locator(".photo-item").first().click();
  await expect(page.locator(".photo-infowindow")).toBeVisible();
  await expect(b).toHaveText("Hide photos");
  expect(await pins()).toBe(3);
  // Clear of Google's button on the right, and inside the map.
  const [w, right] = await page.evaluate(() => [document.querySelector(".map-wrap").getBoundingClientRect().right, Math.max(...[...document.querySelectorAll(".map-buttons .btn")].map((x) => x.getBoundingClientRect().right))]);
  expect(right).toBeLessThan(w - 55);
});

test("Hide photos takes the bike and both ends of a teleport off, not the line", async ({ page, context }) => {
  const ride = await seedRide({ pings: false });
  const now = Date.now();
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { startUtc: iso(now - 24 * 3600e3), startDate: iso(now - 24 * 3600e3).slice(0, 10) });
  const at = (min, lon, event) => ({ t: iso(now - min * 60e3), lon, lat: 44.2, ele: 200, ...(event ? { event } : {}) });
  await mock.pings([at(300, -72.7), at(290, -72.69, "Tracking turned off from device."), at(30, -72.2), at(20, -72.19), at(10, -72.18)]);
  await photos(context, ride);
  await page.goto(SITE);
  const b = page.locator("#btn-photos");
  await expect(b).toBeVisible();
  const shown = () => page.evaluate(() => ({ bike: !!window.tracker.latestMarker.map, ends: window.tracker.teleportObjs.filter((o) => o.end).map((o) => !!o.obj.map), line: window.tracker.teleportObjs.filter((o) => !o.end).map((o) => !!o.obj.map), photos: window.tracker.photoMarkers.filter((m) => m.map).reduce((n, m) => n + m._group.photos.length, 0) }));
  const all = { bike: true, ends: [true, true], line: [true], photos: 3 };
  expect(await shown()).toEqual(all);
  await b.evaluate((el) => el.click());
  expect(await shown()).toEqual({ bike: false, ends: [false, false], line: [true], photos: 0 });
  // A new position keeps them off.
  await mock.pings([at(300, -72.7), at(290, -72.69, "Tracking turned off from device."), at(30, -72.2), at(20, -72.19), at(10, -72.18), at(1, -72.17)]);
  await page.evaluate(() => refreshLive());
  await expect.poll(() => page.evaluate(() => window.tracker.trackData.features.length)).toBe(6);
  await page.waitForTimeout(500);
  expect(await shown()).toEqual({ bike: false, ends: [false, false], line: [true], photos: 0 });
  await b.evaluate((el) => el.click());
  expect(await shown()).toEqual(all);
});

test("Hide photos takes the camp tents off too", async ({ page, context }) => {
  const ride = await seedRide({ pings: false });
  const now = Date.now();
  await mock.pings([0, 1, 2, 3].map((i) => ({ t: iso(now - (4 - i) * 600e3), lon: -72.7 + i * 0.02, lat: 44.2, ele: 200, ...(i === 3 ? { event: "Tracking turned off from device." } : {}) })));
  await photos(context, ride);
  await page.goto(SITE);
  const b = page.locator("#btn-photos");
  await expect(b).toBeVisible();
  const tents = () => page.evaluate(() => window.tracker.campObjs.map((o) => !!o.marker.map));
  const tap = () => b.evaluate((el) => el.click());
  expect(await tents()).toEqual([true]);
  await tap();
  expect(await tents()).toEqual([false]);
  // A redraw (new position, recorded track) keeps them off.
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("tracker:track-updated")));
  await page.waitForTimeout(500);
  expect(await tents()).toEqual([false]);
  await tap();
  expect(await tents()).toEqual([true]);
  // The photos go away while hidden: the button stays until the tents are back.
  await tap();
  await page.evaluate(() => { window.tracker.photos = []; renderPhotos(); });
  await expect(b).toHaveText("Show icons"); // the way back stays, then goes
  await tap();
  await expect(b).toBeHidden();
  expect(await tents()).toEqual([true]);
});
