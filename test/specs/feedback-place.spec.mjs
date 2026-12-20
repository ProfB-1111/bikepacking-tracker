// Where the Feedback button sits (Evan, 2026-12-20): out of the way of maps and photos.
// Computer: live map → end of the left column; album → under the elevation profile;
// Go somewhere → under the search panel. Phone: only reached by scrolling
// (album: just below the screen; Go somewhere: end of its scrolling panel).
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

const HOSTS = { "index.html": "aside.sidebar", "album.html": "section.where", "go.html": "section.panel" };

for (const [file, host] of Object.entries(HOSTS)) {
  test(`${file}: Feedback button in its place, not under the map`, async ({ page, context }, info) => {
    await context.addInitScript(() => { try { sessionStorage.setItem("rs.app", "rider"); } catch (e) {} });
    await seedRide({ kind: "live" });
    await page.goto(SITE + file);
    if (file === "index.html") await expect(page.locator("#status-line")).toContainText("Riding");
    await page.waitForLoadState("load");
    const foot = page.locator(`${host} > .rs-fb-foot`);
    await expect(foot).toHaveCount(1);
    // Nothing of the button below the main layout on a computer: the page fills the window exactly.
    const r = await page.evaluate(() => ({ docH: document.documentElement.scrollHeight, vh: innerHeight, top: document.querySelector(".rs-fb-foot").getBoundingClientRect().top }));
    if (info.project.name === "desktop") expect(r.docH).toBe(r.vh);
    if (info.project.name === "phone" && file === "album.html") expect(r.top).toBeGreaterThanOrEqual(r.vh - 1);
    if (info.project.name === "phone" && file === "index.html") expect(r.top).toBeGreaterThan(r.vh);
  });
}

test("album for followers: no button, page doesn't scroll", async ({ page }, info) => {
  await seedRide({ kind: "live" });
  await page.goto(SITE + "album.html");
  await page.waitForTimeout(1000);
  await expect(page.locator(".rs-fb-foot")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
});
