// Marking today as a rest day: Studio's today square, the live map, Base Camp.
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

const t = (min) => new Date(Date.now() - min * 60e3).toISOString().replace(/\.\d+Z/, "Z");
const card = (page, title) => page.locator("#cards .card", { has: page.locator("h2", { hasText: title }) });
const square = (page) => page.locator("#btn-today"); // asks "rest day?"
const todayLink = (page) => page.locator(".strip a.today"); // opens the map

// Started two days ago; rode n points of the route yesterday (or today).
async function ride(n = 0, day = 1) {
  const r = await seedRide({ kind: "live", pings: false });
  const start = new Date(Date.now() - 2 * 864e5);
  await mock.admin("PUT", `/admin/rides/${r.id}`, { startUtc: start.toISOString(), startDate: start.toISOString().slice(0, 10), dayPlan: { dist: [8000, 10000], climb: null, rest: 0, weekStart: null } });
  const pings = r.line.slice(0, n).map((c, i) => ({ t: t(day * 1440 + (n - 1 - i) * 2), lon: c[0], lat: c[1], ele: c[2] }));
  await mock.pings(pings);
  return { ...r, sent: pings };
}
const mark = async (page) => {
  await square(page).click();
  await page.getByRole("button", { name: "Make today a rest day" }).click();
  await expect(square(page)).toHaveClass(/rest/);
};

test.describe("rider", () => {
  test.use({ who: "rider" });

  test("mark today, then undo; other removed ranges and every ping stay", async ({ page }) => {
    const r = await ride(8);
    const other = { from: t(20000), to: t(19000), label: "Sat, Jul 4" };
    await mock.admin("PUT", `/admin/rides/${r.id}`, { excluded: [other] });
    await page.goto(SITE + "studio.html");
    const before = (await mock.admin("GET", `/rides/${r.id}/track`)).features.length;
    await mark(page);
    expect(page.url()).toContain("studio.html"); // the card behind it didn't open
    await expect(page.locator("#ride-pill")).toContainText("Rest day");
    await expect(card(page, "Today at a glance")).toContainText("Tomorrow starts from here.");
    const a = new URL(await card(page, "Tomorrow at a glance").getAttribute("href"), SITE).searchParams.get("a").split(",").map(Number);
    expect(Math.abs(a[1] - r.line[7][0])).toBeLessThan(0.002);
    expect((await mock.admin("GET", `/rides/${r.id}`)).excluded).toHaveLength(2);
    expect((await mock.admin("GET", `/rides/${r.id}/track`)).features.length).toBe(before);

    await page.reload();
    await expect(square(page)).toHaveClass(/rest/);
    await square(page).click();
    await page.getByRole("button", { name: "Riding today after all" }).click();
    await expect(square(page)).not.toHaveClass(/rest/);
    await expect(page.locator("#ride-pill")).toHaveText(/^Live · Day \d$/);
    expect((await mock.admin("GET", `/rides/${r.id}`)).excluded.map((x) => x.label)).toEqual([other.label]);
  });

  test("the finish date moves one day later", async ({ page }) => {
    await ride(8);
    await page.goto(SITE + "studio.html");
    const finish = async () => Date.parse(`${(await page.locator(".daycount").textContent()).match(/Finish around \w+ (\w+ \d+)/)[1]} 2027 UTC`);
    const was = await finish();
    await mark(page);
    expect((await finish() - was + 365 * 864e5) % (365 * 864e5)).toBe(864e5); // may cross New Year
  });

  test("riding after all: it's a riding day again by itself", async ({ page }) => {
    const r = await ride(8);
    await page.goto(SITE + "studio.html");
    await mark(page);
    await mock.pings([...r.sent, ...r.line.slice(8, 13).map((c, i) => ({ t: t(5 - i), lon: c[0], lat: c[1] }))]);
    await page.reload();
    await expect(todayLink(page)).toBeVisible();
    await expect(todayLink(page)).not.toHaveClass(/rest/);
    await todayLink(page).click();
    await expect(page).toHaveURL(/day=/);
    await expect(page.locator("#status-line")).toContainText("Riding");
  });

  test("a day's square opens the map on that whole day", async ({ page }) => {
    const r = await ride(8);
    await mock.pings([...r.sent, ...r.line.slice(8, 13).map((c, i) => ({ t: t(5 - i), lon: c[0], lat: c[1] }))]);
    await page.goto(SITE + "studio.html");
    for (const sel of [".strip a.done", ".strip a.today"]) {
      await page.goto(SITE + "studio.html");
      const key = new URL(await page.locator(sel).getAttribute("href"), SITE).searchParams.get("day");
      await page.locator(sel).click();
      await expect(page.locator('#glance [aria-pressed="true"]')).toHaveAttribute("data-day-key", key);
      // The whole day is on the screen, and stays the view.
      await page.waitForTimeout(700);
      const inView = await page.evaluate((k) => {
        const b = window.tracker.map.getBounds(), d = window.tracker.days.find((x) => x.key === k);
        return d.pings.every((p) => b.contains({ lat: p.geometry.coordinates[1], lng: p.geometry.coordinates[0] }));
      }, key);
      expect(inView).toBe(true);
    }
  });

  test("a past rest day opens the map where the last riding day ended", async ({ page }) => {
    const r = await ride(8, 3); // rode 3 days ago, then two rest days
    await mock.admin("PUT", `/admin/rides/${r.id}`, { startUtc: new Date(Date.now() - 4 * 864e5).toISOString(), startDate: new Date(Date.now() - 4 * 864e5).toISOString().slice(0, 10) });
    // Tracking from camp, a little off, on the second rest day.
    await mock.pings([...r.sent, { t: t(1440), lon: r.line[7][0] + 0.003, lat: r.line[7][1] }]);
    await page.goto(SITE + "studio.html");
    const links = page.locator(".strip a.rest");
    await expect(links).toHaveCount(2); // none for a rest day before any riding
    for (const i of [0, 1]) {
      await page.goto(SITE + "studio.html");
      await links.nth(i).click();
      await expect(page.locator("#map")).toContainText(/Rest day.*'s ride ended/);
      await page.waitForTimeout(600);
      const c = await page.evaluate(() => { const m = window.tracker.map.l, c = m.getCenter(); return { lon: c.lng, lat: c.lat, zoom: m.getZoom() }; });
      expect(c.zoom).toBeGreaterThanOrEqual(12);
      expect(c.zoom).toBeLessThanOrEqual(15);
      expect(Math.abs(c.lon - r.line[7][0])).toBeLessThan(0.01);
      expect(Math.abs(c.lat - r.line[7][1])).toBeLessThan(0.01);
    }
  });

  test("a day the ride doesn't have: the map opens as usual", async ({ page }) => {
    await ride(8);
    await page.goto(SITE + "?day=2020-01-01");
    await expect(page.locator("#glance .strip button").first()).toBeVisible();
    await expect(page.locator('#glance [aria-pressed="true"]')).toHaveCount(0);
  });

  test("tracking from camp doesn't take the rest day choice away", async ({ page }) => {
    const r = await ride(8);
    const c = r.line[7], dot = { t: t(3), lon: c[0], lat: c[1] };
    await mock.pings([...r.sent, dot]);
    await page.goto(SITE + "studio.html");
    await mark(page);
    await square(page).click();
    await expect(page.locator(".rest-dlg a")).toHaveAttribute("href", /day=/); // the map is still one tap away
    await page.getByRole("button", { name: "Riding today after all" }).click();
    await expect(square(page)).not.toHaveClass(/rest/);
  });

  test("calendar squares show each day's distance and climbing, in squares of one size", async ({ page }) => {
    const r = await ride(8);
    await mock.pings([...r.sent, ...r.line.slice(8, 13).map((c, i) => ({ t: t(5 - i), lon: c[0], lat: c[1], ele: c[2] }))]);
    await page.goto(SITE + "studio.html");
    const done = page.locator(".strip .done");
    await expect(done).toHaveCount(1);
    await expect(done.locator("b")).toHaveText(/^[34] mi$/); // about 6 km, in miles
    await expect(done.locator("em")).toHaveText(/^↑3\d\d$/); // 7 × 15 m, in feet
    await expect(todayLink(page).locator("b")).toHaveText(/^[23] mi$/);
    await expect(page.locator(".strip-key")).toHaveText("Each day: miles ridden, ↑ feet climbed");
    // Set to km: kilometres and metres, in the squares and the line below.
    await page.evaluate(() => window.Units.set(true));
    await expect(done.locator("b")).toHaveText(/^[56] km$/);
    await expect(done.locator("em")).toHaveText(/^↑(9|10)\d$/); // 7 × 15 m
    await expect(page.locator(".strip-key")).toHaveText("Each day: km ridden, ↑ metres climbed");
    const sizes = await page.locator(".strip > *").evaluateAll((els) => els.map((e) => e.offsetHeight));
    expect(new Set(sizes)).toEqual(new Set([40]));
  });

  test("couldn't save: says so, and nothing changes", async ({ page }) => {
    await ride(8);
    await page.goto(SITE + "studio.html");
    await square(page).click();
    await page.route("**/admin/rides/**", (x) => x.fulfill({ status: 500, body: "{}", headers: { "Access-Control-Allow-Origin": "*" } }));
    await page.getByRole("button", { name: "Make today a rest day" }).click();
    await expect(page.locator(".rest-dlg .err")).toContainText("Couldn't save it");
    await expect(square(page)).not.toHaveClass(/rest/);
  });

  test("Base Camp doesn't list it as a removed day", async ({ page }) => {
    const r = await ride(8);
    await page.goto(SITE + "studio.html");
    await mark(page);
    await page.goto(`${SITE}admin.html#ride=${r.id}`);
    await expect(page.locator(".trail-day").first()).toBeVisible();
    await expect(page.locator(".trail-day.removed")).toHaveCount(0);
  });
});

test.describe("follower", () => {
  test.use({ who: "follower" });
  const today = () => new Date(Date.now()).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const marked = (r) => mock.admin("PUT", `/admin/rides/${r.id}`, { excluded: [{ from: `${today()}T12:00:00.500Z`, to: `${today()}T12:00:00.501Z`, label: `Rest day ${today()}` }] });

  test("live map: status and calendar say rest day", async ({ page }) => {
    await marked(await ride(8));
    await page.goto(SITE);
    await expect(page.locator("#status-line")).toContainText(/^Rest day today · last update/);
    await expect(page.locator("#status-line")).toHaveAttribute("data-state", "rest");
    await expect(page.locator("#glance .strip .today")).toHaveClass(/rest/);
    await expect(page.locator("#glance .strip .rode")).toHaveCount(1);
  });

  test("before the first ping", async ({ page }) => {
    await marked(await ride(0));
    await page.goto(SITE);
    await expect(page.locator("#status-line")).toHaveText("Rest day today");
  });

  test("can't mark a day", async ({ page }) => {
    await ride(8);
    await page.goto(SITE + "studio.html");
    await square(page).click();
    await expect(page.locator(".rest-dlg")).toContainText("sign in on Base Camp");
    await expect(page.getByRole("button", { name: "Make today a rest day" })).toHaveCount(0);
  });
});
