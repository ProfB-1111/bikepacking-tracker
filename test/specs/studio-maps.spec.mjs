// Studio's At a glance mini maps use the same map files as the planner, so a
// route map the planner saved on the phone shows there too.
import { test, expect, KIT, SITE } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

test.use({ who: "rider" });

test("At a glance asks for the planner's map address, and uses the planner's saved copy", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  const asked = [];
  page.on("request", (r) => { if (r.url().includes("/tiles/")) asked.push(r.url()); });
  await page.goto(SITE + "studio.html");
  await expect(page.locator("[data-minimap]").first()).toHaveAttribute("title", /Map not shown/);
  const repo = KIT ? "testrider/ride-studio/" : "";

  expect(asked.length).toBeGreaterThan(0);
  for (const u of asked) expect(u, u).toContain(`/tiles/${repo}${ride.id}--`);
  // A copy the planner saved: Studio reads it instead of asking the Worker.
  await page.evaluate(async (urls) => {
    const c = await caches.open("plan-data-v1");
    for (const u of urls) await c.put(u, new Response(new Blob(["not really a map"]), { headers: { "Content-Type": "application/octet-stream" } }));
  }, [...new Set(asked.map((u) => u.split("?")[0]))]);
  asked.length = 0;
  await page.reload();
  await expect(page.locator("[data-minimap]").first()).toHaveAttribute("title", /Map not shown/);
  expect(asked).toEqual([]);
});

test("Studio home's drawings have contour lines behind them, no ovals", async ({ page }) => {
  await seedRide({ kind: "live" });
  await page.goto(SITE + "studio.html");
  const pic = page.locator('svg[aria-label^="The whole route"]').first();
  await expect(pic.locator('path[stroke="#1d3a31"]')).toHaveCount(1);
  await expect(pic.locator("ellipse")).toHaveCount(0);
});
