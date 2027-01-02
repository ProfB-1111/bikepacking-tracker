// Planner: "C = me", and POIs beside the route that can be tapped without
// moving A or B (issues 54 and 58); undo and redo (58, 59).
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

test.use({ who: "rider" });

const plan = (page) => page.evaluate(() => { const { a, b, c } = window.__plan; return { a, b, c }; });
const at = (c) => ({ latitude: c[1], longitude: c[0], accuracy: 5 });
async function open(page, context, ride, where) {
  await context.grantPermissions(["geolocation"], { origin: new URL(SITE).origin });
  await context.setGeolocation(at(where));
  await page.addInitScript(() => { const g = navigator.geolocation, ask = g.getCurrentPosition.bind(g); g.getCurrentPosition = (ok, no, o) => ask(ok, no, { ...o, maximumAge: 0 }); });
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  await expect.poll(() => page.evaluate(() => window.__plan.routes.length)).toBeGreaterThan(0);
}
async function setAB(page) {
  const prof = page.locator("#profile"), box = await prof.boundingBox();
  for (const x of [0.3, 0.6]) await prof.click({ position: { x: box.width * x, y: box.height / 2 } });
  await expect.poll(async () => (await plan(page)).b != null).toBe(true);
}

test("C = me: needs A and B, lands where the rider is, and only between them", async ({ page, context }) => {
  const ride = await seedRide({ kind: "live" }), n = ride.line.length;
  await open(page, context, ride, ride.line[Math.round(n * 0.45)]);
  await expect(page.locator("#btn-whole")).toHaveCount(0);
  const c = page.locator("#btn-c-here"), toast = page.locator("#toast");
  await c.click();
  await expect(toast).toHaveText("Set A and B first");
  await setAB(page);
  await c.click();
  await expect(toast).toHaveText("C set to your location");
  const s = await plan(page);
  expect(s.c).toBeGreaterThan(Math.min(s.a, s.b));
  expect(s.c).toBeLessThan(Math.max(s.a, s.b));
  const off = await page.evaluate(([lon, lat]) => { const p = window.__plan.markers.c.getLngLat(); return Math.hypot((p.lng - lon) * 80000, (p.lat - lat) * 110540); }, ride.line[Math.round(n * 0.45)]);
  expect(off, "meters from the rider").toBeLessThan(30);
  await expect(page.locator("#btn-split")).toHaveAttribute("aria-pressed", "true");

  await context.setGeolocation(at(ride.line[Math.round(n * 0.9)])); // past B
  await c.click();
  await expect(toast).toContainText("not between A and B");
  expect((await plan(page)).c).toBe(s.c);
  // All six buttons still fit, with nothing cut off.
  expect(await page.locator(".tools button").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))).toEqual([]);
});

test("a POI near the route opens without moving A or B", async ({ page, context }) => {
  const ride = await seedRide({ kind: "live" }), n = ride.line.length, i = Math.round(n * 0.6); // clear of the alternate
  await mock.admin("PUT", `/admin/rides/${ride.id}/notes`, { sources: ["p.gpx"], notes: [{ src: "p.gpx", lat: ride.line[i][1], lng: ride.line[i][0], title: "Water", letter: "W", color: "#3498db" }] });
  await open(page, context, ride, ride.line[i]);
  await expect(page.locator(".note-pin")).toHaveCount(1);
  await setAB(page);
  await page.evaluate(() => window.__plan.map.jumpTo({ center: window.__plan.noteMarkers[0].getLngLat(), zoom: 13 }));
  const before = await plan(page);
  const where = () => page.evaluate(() => {
    const S = window.__plan, m = S.map, box = m.getContainer().getBoundingClientRect(), p = m.project(S.noteMarkers[0].getLngLat());
    return { x: box.left + p.x, y: box.top + p.y };
  });
  const pop = page.locator(".note-pop");
  const p = await where();
  await page.mouse.click(p.x, p.y); // on it
  await expect(pop).toContainText("Water");
  await page.mouse.click(p.x, p.y);
  await expect(pop).toHaveCount(0);
  // Just missing it: the POI still wins over the route right under it.
  await page.waitForTimeout(400);
  const q = await where(); // opening it can move the map
  const side = await page.evaluate(() => { // straight away from the line, 15 px from the pin
    const S = window.__plan, r = S.routes[S.routeIdx].pts, p = S.noteMarkers[0].getLngLat();
    let k = 0; r.forEach((c, j) => { if (Math.hypot(c.lon - p.lng, c.lat - p.lat) < Math.hypot(r[k].lon - p.lng, r[k].lat - p.lat)) k = j; });
    const a = S.map.project([r[k - 1].lon, r[k - 1].lat]), b = S.map.project([r[k + 1].lon, r[k + 1].lat]), d = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: -(b.y - a.y) / d, y: (b.x - a.x) / d };
  });
  await page.mouse.click(q.x + side.x * 15, q.y + side.y * 15);
  await expect(pop).toContainText("Water");
  expect(await plan(page)).toEqual(before);
  await page.waitForTimeout(400);
  // Well beside the line (it used to count as a tap on it): A and B stay.
  const w = await where();
  await page.mouse.click(w.x + side.x * 34, w.y + side.y * 34);
  await page.waitForTimeout(300);
  expect(await plan(page)).toEqual(before);
  // On the line, away from the POI: still moves the nearer one.
  const o = await where();
  await page.mouse.click(o.x + side.y * 60, o.y - side.x * 60);
  await expect.poll(() => plan(page)).not.toEqual(before);
});

test("undo and redo: taps, a drag as one step, clear, reverse", async ({ page, context }) => {
  const ride = await seedRide({ kind: "live" });
  await open(page, context, ride, ride.line[10]);
  const undo = page.locator("#btn-undo"), redo = page.locator("#btn-redo");
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  await setAB(page);
  const two = await plan(page);
  // Drag A along the strip above the profile: many moves, one step.
  const svg = await page.locator("#profile").boundingBox();
  const x = await page.evaluate(() => window.__plan.profileClientX(window.__plan.a));
  await page.mouse.move(x, svg.y + 8);
  await page.mouse.down();
  await page.mouse.move(x - 50, svg.y + 8, { steps: 6 });
  await page.mouse.up();
  const moved = await plan(page);
  expect(moved.a).toBeLessThan(two.a - 100);
  await page.locator("#btn-clear").click();
  expect(await plan(page)).toEqual({ a: null, b: null, c: null });
  await undo.click();
  expect(await plan(page)).toEqual(moved);
  await undo.click();
  expect(await plan(page)).toEqual(two);
  await redo.click();
  expect(await plan(page)).toEqual(moved);
  await undo.click();
  await undo.click();
  expect(await plan(page)).toEqual({ a: two.a, b: null, c: null });
  await undo.click();
  expect((await plan(page)).a).toBeNull();
  await expect(undo).toBeDisabled();
  for (let i = 0; i < 2; i++) await redo.click();
  expect(await plan(page)).toEqual(two);
  // Something new ends the redo.
  await page.locator("#btn-split").click();
  await expect(redo).toBeDisabled();
  await undo.click();
  expect(await plan(page)).toEqual(two);
  // Another route, and back.
  await page.evaluate(() => window.__plan.map.jumpTo({ center: window.__plan.routes.at(-1).pts.at(-1), zoom: 13 }));
  const end = await page.evaluate(() => { const S = window.__plan, b = S.map.getContainer().getBoundingClientRect(), q = S.routes.at(-1).pts.at(-1), p = S.map.project([q.lon, q.lat]); return { x: b.left + p.x, y: b.top + p.y }; });
  await page.mouse.click(end.x, end.y);
  await expect.poll(() => page.evaluate(() => window.__plan.routeIdx)).not.toBe(0);
  await undo.click();
  expect(await page.evaluate(() => window.__plan.routeIdx)).toBe(0);
  expect(await plan(page)).toEqual(two);
  // Ridden the other way: undo still goes back over the same ground.
  const total = await page.evaluate(() => window.__plan.routes[0].totalM);
  const spots = async () => { const p = await plan(page); return [p.a, p.b].map((m) => m && Math.round(total - m)); };
  await page.locator("#route-tabs .r-rev").first().evaluate((el) => el.click());
  expect(await spots()).toEqual([Math.round(two.b), Math.round(two.a)]);
  await undo.click();
  expect(await spots()).toEqual([null, Math.round(two.a)]);
  await redo.click();
  expect(await spots()).toEqual([Math.round(two.b), Math.round(two.a)]);
});

test("undo and redo keep clear of the other map buttons, tall map or short", async ({ page, context }) => {
  const ride = await seedRide({ kind: "live" });
  await open(page, context, ride, ride.line[10]);
  for (const find of [true, false]) for (const h of ["", "420px", "340px", "220px", "190px"]) {
    const hits = await page.evaluate(([find, h]) => {
      document.getElementById("btn-find").hidden = !find;
      const wrap = document.querySelector(".map-wrap");
      wrap.style.flex = h ? "none" : ""; wrap.style.height = h;
      const box = (e) => e.getBoundingClientRect(), u = box(document.querySelector(".ab-undo")), w = box(wrap);
      const out = [...document.querySelectorAll("#btn-full, #btn-find, #btn-locate, #btn-wx, .maplibregl-ctrl-group")].filter((e) => { const r = box(e); return r.width && r.left < u.right && r.right > u.left && r.top < u.bottom && r.bottom > u.top; }).map((e) => e.id || e.className);
      if (u.bottom > w.bottom) out.push("below the map");
      return out;
    }, [find, h]);
    expect(hits, `${find ? "with" : "without"} search, map ${h || "as it is"}`).toEqual([]);
  }
});
