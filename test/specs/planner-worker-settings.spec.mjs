// Kit only: the planner asks the Worker for its settings (Google key, private
// tracker) behind the saved copy, not before showing it.
import { test, expect, SITE, KIT, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

const PLAN = SITE + "plan/index.html";
const routes = (page) => page.evaluate(() => window.__plan?.routes?.length || 0);

test.beforeEach(() => test.skip(!KIT, "the tracker's Worker has no /config"));

async function makePrivate() {
  const ride = await seedRide({ kind: "live" });
  await mock.admin("PUT", "/admin/viewer", { password: "letmein" });
  return ride;
}

test("private tracker, first visit: the password first, then the ride", async ({ page, log }) => {
  const ride = await makePrivate();
  await page.goto(PLAN);
  const lock = page.locator(".lock-card");
  await expect(lock).toContainText("This ride is private");
  expect(await routes(page)).toBe(0);
  await expect(page.locator("#ride")).not.toContainText(ride.name);
  await lock.locator("input").fill("letmein");
  await lock.locator("button").click();
  await expect(lock).toBeHidden();
  await expect.poll(() => routes(page)).toBeGreaterThan(1);
  expect(log.errors).toEqual([]);
});

test("private tracker, password known: saved copy at once on a weak signal, no lock", async ({ page, network }) => {
  await makePrivate();
  await page.goto(PLAN);
  await page.locator(".lock-card input").fill("letmein");
  await page.locator(".lock-card button").click();
  await expect.poll(() => routes(page)).toBeGreaterThan(1);
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
  await network("weak");
  const t0 = Date.now();
  await page.goto(PLAN, { waitUntil: "commit" });
  await expect.poll(() => routes(page), { timeout: 20_000, intervals: [50] }).toBeGreaterThan(1);
  expect(Date.now() - t0).toBeLessThan(3000);
  await expect(page.locator(".lock-card")).toHaveCount(0);
  await network(true);
});

test("private tracker, password changed: the new one is asked for behind the saved copy", async ({ page }) => {
  await makePrivate();
  await page.goto(PLAN);
  await page.locator(".lock-card input").fill("letmein");
  await page.locator(".lock-card button").click();
  await expect.poll(() => routes(page)).toBeGreaterThan(1);
  await mock.admin("PUT", "/admin/viewer", { password: "second" });
  const other = await seedRide({ kind: "planned", name: "Spring tour" });
  await page.reload();
  const lock = page.locator(".lock-card");
  await expect(lock).toContainText("This ride is private");
  await expect(page.locator("#ride")).not.toContainText(other.name);
  await lock.locator("input").fill("second");
  await lock.locator("button").click();
  await expect(page.locator("#ride")).toContainText(other.name);
});

test("a Google key added later brings Google's map in, without a reload", async ({ page, context }) => {
  await seedRide({ kind: "live" });
  let key = "";
  await context.route(/workers\.dev\/config$/, async (route) => route.fulfill({ body: JSON.stringify({ googleMapsKey: key, private: false }), headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } }));
  await page.goto(PLAN);
  await expect.poll(() => routes(page)).toBeGreaterThan(1);
  const google = () => page.evaluate(() => !!window.__plan.map.getStyle()?.sources?.google);
  expect(await google()).toBe(false);
  key = "test-key";
  await page.reload();
  await expect.poll(google).toBe(true);
});
