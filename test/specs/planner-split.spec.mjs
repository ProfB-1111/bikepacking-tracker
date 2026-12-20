// Planner: the bar between the map and the elevation profile (Evan, 2026-12-20).
// Dragging it changes how the room is shared; A–B stays in view, taking the
// same share of the map as before; the choice is kept for next time.
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

// Where A and B are on the map, as a share of its width and height.
const abBox = (page) => page.evaluate(() => {
  const S = window.__plan, el = document.getElementById("map");
  const pa = S.map.project(S.markers.a.getLngLat()), pb = S.map.project(S.markers.b.getLngLat());
  const W = el.clientWidth, H = el.clientHeight;
  return { W, H, x0: Math.min(pa.x, pb.x) / W, x1: Math.max(pa.x, pb.x) / W, y0: Math.min(pa.y, pb.y) / H, y1: Math.max(pa.y, pb.y) / H };
});
const fill = (b) => Math.max(b.x1 - b.x0, b.y1 - b.y0);
const inside = (b) => b.x0 >= 0 && b.x1 <= 1 && b.y0 >= 0 && b.y1 <= 1;

test("drag the bar: map and profile share the room differently, A–B stays framed", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  const prof = page.locator("#profile");
  await expect.poll(() => page.evaluate(() => window.__plan.routes.length)).toBeGreaterThan(0);
  const pb = await prof.boundingBox();
  await prof.click({ position: { x: pb.width * 0.3, y: pb.height / 2 } });
  await prof.click({ position: { x: pb.width * 0.6, y: pb.height / 2 } });
  await expect.poll(() => page.evaluate(() => window.__plan.b != null)).toBe(true);
  await page.locator("#btn-fit").click();
  await page.waitForTimeout(800);
  const before = await abBox(page);
  expect(inside(before)).toBe(true);
  const pfBefore = (await prof.boundingBox()).height;

  let prev = before;
  for (const dy of [-120, 160]) { // smaller map, then bigger map
    const bar = await page.locator("#split").boundingBox();
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2 + dy / 2, { steps: 4 });
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2 + dy, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await abBox(page);
    expect(after.H - prev.H, "map height follows the drag").toBeCloseTo(dy, -1);
    prev = after;
    expect(inside(after), "A and B still on the map").toBe(true);
    expect(fill(after)).toBeCloseTo(fill(before), 1);
  }
  const pfAfter = (await prof.boundingBox()).height;
  expect(pfAfter).toBeLessThan(pfBefore - 20); // net 40 px down: profile smaller

  // Kept for next time.
  const saved = await page.evaluate(() => localStorage.getItem("plan.split"));
  expect(Number(saved)).toBeGreaterThan(0);
  await page.reload();
  await expect.poll(async () => Math.round((await prof.boundingBox()).height)).toBe(Math.round(pfAfter));
});
