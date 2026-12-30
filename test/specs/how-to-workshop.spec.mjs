// The guide's Workshop jobs (how-to.html#ws-…): every link and "?" works, and
// their steps give what "It worked if" promises, down to the Studio's cards.
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { routeLine } from "../lib/seed.mjs";

test.use({ who: "rider", standalone: true });
const whole = routeLine(81);
const gpx = (name, pts, ele = true) => ({ name: `${name}.gpx`, mimeType: "application/gpx+xml", buffer: Buffer.from(`<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${pts.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}">${ele ? `<ele>${e}</ele>` : ""}</trkpt>`).join("")}</trkseg></trk></gpx>`) });
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");

async function newRide() {
  const at = Date.now() + 5 * 864e5;
  return mock.admin("POST", "/admin/rides", { name: "Loop", startUtc: iso(at), startDate: iso(at).slice(0, 10), intervalMin: 10, dayPlan: { dist: [20000, 40000], climb: null, rest: 0 } });
}
async function workshop(page, ride, files) {
  await page.goto(SITE + `routes.html?ride=${ride.id}`);
  await expect(page.locator("#send-ride")).toHaveValue(ride.id);
  await page.locator("#file-in").setInputFiles(files);
  await expect(page.locator(".file")).toHaveCount(files.length);
}
async function send(page, as) {
  await page.locator("#send-target").selectOption({ label: as });
  await page.locator("#btn-send").click();
  await expect(page.locator("#send-msg")).toContainText(as.startsWith("Replace") ? "Replaced" : "Sent");
}
async function miles(page) {
  await page.goto(SITE + "studio.html");
  const card = page.locator(".card.ride");
  await expect(page.locator("#net")).toContainText("Online"); // past its saved copy
  await expect(card).toContainText("mi planned");
  return Number((await card.innerText()).match(/(\d+)\s*mi planned/)[1]);
}

test("every job opens from the list, and every ? has its text", async ({ page }) => {
  await page.goto(SITE + "guide/how-to.html");
  const ids = await page.locator('#how-list a[href^="#ws-"]').evaluateAll((a) => a.map((x) => x.hash.slice(1)));
  expect(ids.length).toBe(14);
  const bad = await page.evaluate(() => [
    ...[...document.querySelectorAll('a[href^="#ws-"]')].filter((a) => !document.getElementById(a.hash.slice(1))).map((a) => a.hash),
    ...[...document.querySelectorAll("[data-pop]")].filter((q) => !document.getElementById(q.dataset.pop)).map((q) => q.dataset.pop)]);
  expect(bad).toEqual([]);
  for (const id of ids) {
    await page.evaluate((h) => { location.hash = h; }, id);
    const job = page.locator(`#${id}`);
    await expect(job).toBeVisible();
    for (const q of await job.locator("[data-pop]").all()) {
      await q.click();
      await expect(page.locator("#how-pop-body")).not.toBeEmpty();
      const img = page.locator("#how-pop-body img");
      if (await img.count()) await expect.poll(() => img.first().evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
      await page.locator("#how-pop-x").click();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), id).toBeLessThanOrEqual(0);
  }
});

test("the whole route once: right miles; with its day files too: double", async ({ page }) => {
  const ride = await newRide();
  await workshop(page, ride, [gpx("Whole", whole)]);
  await send(page, "New main route");
  const once = await miles(page);
  await page.goto(SITE + `routes.html?ride=${ride.id}`);
  const x = page.locator(".file .x");
  await x.click(); await x.click();
  await expect(page.locator(".file")).toHaveCount(0);
  await page.locator("#file-in").setInputFiles([gpx("Day_1", whole.slice(0, 41)), gpx("Day_2", whole.slice(40))]);
  await expect(page.locator(".file")).toHaveCount(2);
  await send(page, "New main route");
  expect(Math.abs((await miles(page)) - 2 * once)).toBeLessThanOrEqual(1);
  // "Too many miles": Remove the extra one in Base Camp.
  await page.goto(SITE + `admin.html#ride=${ride.id}`);
  const row = page.locator(".route").first(), rm = row.locator("button.danger");
  await rm.click(); await rm.click();
  await expect(page.locator(".route")).toHaveCount(2);
  // "Set where the ride starts".
  await page.locator(".route-group").first().evaluate((d) => { d.open = true; });
  await page.locator(".route").first().getByLabel("Use as the starting route").check();
  await expect(page.locator(".start-note")).toContainText("Ridden as drawn");
  await page.locator(".flip").click();
  await expect(page.locator(".start-note")).toContainText("Ridden backwards");
  expect(Math.abs((await miles(page)) - once)).toBeLessThanOrEqual(1);
});

test("overlap, elevation, split, replace, alternate, stops", async ({ page }) => {
  test.setTimeout(90_000);
  const ride = await newRide();
  await workshop(page, ride, [gpx("First", whole.slice(0, 51), false), gpx("Second", whole.slice(40))]);
  await page.locator(".ov", { hasText: /^First.gpx runs over/ }).getByRole("button", { name: "Select" }).click();
  await page.getByRole("button", { name: "Delete A–B" }).first().click();
  await expect(page.locator("#overlaps")).toContainText("None found");
  await expect(page.locator("#wprof-none")).toContainText("No elevation in this file");
  await page.locator("#btn-ele").click();
  await expect(page.locator("#wprof-none")).toBeHidden({ timeout: 40_000 });
  await send(page, "New main route");
  await page.locator(".file", { hasText: "Second" }).locator("input[type=checkbox]").uncheck();
  await send(page, "Replace: First");
  await send(page, "New alternate route");
  expect((await mock.get(`/rides/${ride.id}`)).routes.map((r) => r.role).sort()).toEqual(["alt", "main", "main"]);
  await page.locator("#btn-add-poi").click();
  await page.locator("#map").click({ position: { x: 150, y: 70 } });
  await page.locator("#files, #poi-list").getByRole("button", { name: "Save" }).click();
  // The stop may have gone to the other file: check both.
  await page.locator(".file", { hasText: "Second" }).locator("input[type=checkbox]").check();
  await page.getByRole("button", { name: "Send 1 POI to the planner" }).click();
  await expect(page.locator("#send-msg")).toContainText("Sent 1 note");
});
