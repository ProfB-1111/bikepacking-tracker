// "?" help icons (js/qtip.js): each page shows its icons, hover or tap opens the words.
import { test, expect, expectClean, KIT, SITE, mock } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";
import { NORMAL_FAILS as BASE_FAILS, TRACKER_KNOWN } from "../lib/expected.mjs";
const NORMAL_FAILS = KIT ? BASE_FAILS : [...BASE_FAILS, ...TRACKER_KNOWN];

const tip = (page, words) => page.locator(".qa-wrap", { has: page.locator(".qa-pop", { hasText: words }) });

// Opens a ? the way this device would (tap on a phone, hover on a computer) and checks the words show.
async function opens(page, isMobile, words) {
  const w = tip(page, words).first();
  await expect(w).toHaveCount(1);
  const pop = w.locator(".qa-pop");
  await expect(pop).toBeHidden();
  if (isMobile) await w.locator(".qa-btn").click(); else await w.locator(".qa-btn").hover();
  await expect(pop).toBeVisible();
  // Inside the screen, not cut off at the side.
  const box = await pop.boundingBox();
  const vw = page.viewportSize().width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  if (isMobile) { await page.mouse.click(5, 5); await expect(pop).toBeHidden(); }
  else await page.mouse.move(0, 0);
}

test.describe("signed in", () => {
  test.use({ who: "rider" });

  test("Studio home: ? on the cards; tapping one doesn't open the card", async ({ page, log, isMobile }) => {
    await seedRide({ kind: "live" });
    await page.goto(SITE + "studio.html");
    await expect(page.locator("#cards")).toContainText("Today at a glance");
    for (const w of ["based on the distance and climbing", "done and left", "need your attention", "where you last checked in", "estimated day and days left"]) await expect(tip(page, w)).toHaveCount(1);
    const url = page.url();
    await opens(page, isMobile, "based on the distance and climbing");
    // The ? sits on a card that's a link: tapping the ? only opens the words.
    await tip(page, "done and left").locator(".qa-btn").click();
    await expect(tip(page, "done and left").locator(".qa-pop")).toBeVisible();
    expect(page.url()).toBe(url);
    expect(await tip(page, "based on the distance").locator("a").getAttribute("href")).toMatch(/^admin\.html(\?to=plan)?$/);
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("Studio home: ? on the Day 1 card of an upcoming ride with a daily plan", async ({ page, log }) => {
    const ride = await seedRide({ kind: "planned" });
    await mock.admin("PUT", `/admin/rides/${ride.id}`, { dayPlan: { dist: [16000, 24000], climb: null, rest: 1, weekStart: null } });
    await page.goto(SITE + "studio.html");
    await expect(page.locator("#cards")).toContainText("Day 1 at a glance");
    await expect(tip(page, "Your estimated day, based on")).toHaveCount(1);
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("Base Camp: ? on the plan, follow, accounts and ride settings", async ({ page, log, isMobile }) => {
    const ride = await seedRide({ kind: "planned" });
    await page.goto(SITE + "admin.html");
    for (const w of ["link or QR code", "Only needed for changes"]) await expect(tip(page, w)).toHaveCount(1);
    await page.goto(SITE + `admin.html?from=workshop#ride=${ride.id}`);
    await expect(page.locator("#view-ride h2", { hasText: "Routes" })).toBeVisible();
    for (const w of [...(KIT ? [] : ["plan per day", "Days off per week"]), "tracking interval", "photo folder", "followers see", "Preview on map", "real roads you rode", "those same recorded tracks", "Goes live on the start date"]) await expect(tip(page, w)).toHaveCount(1);
    await opens(page, isMobile, "tracking interval");
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("Workshop: ? on files, POIs, parts, merge, overlaps, download, devices", async ({ page, log, isMobile }) => {
    await seedRide();
    await page.goto(SITE + "routes.html");
    await expect(page.locator("#ride-ui")).toBeVisible();
    // Two lines, no elevation: Parts and Look up elevation show.
    const seg = (pts) => `<trkseg>${pts.map(([lon, lat]) => `<trkpt lat="${lat}" lon="${lon}"></trkpt>`).join("")}</trkseg>`;
    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>T</name>${seg(routeLine(12))}${seg(routeLine(10, [-72.5, 44.3]))}</trk></gpx>`;
    await page.locator("#file-in").setInputFiles({ name: "two-parts.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) });
    await expect(page.locator("#files")).toContainText("two-parts");
    // Open the file for editing: Parts shows there.
    await page.locator("#files").getByText("two-parts").first().click();
    for (const w of ["stay on this device", "Tap this, then the map", "Adds hills", "Moves this part out", "start or end", "highlighted in red", "Route: course details for MapShare", "For syncing your devices"]) await expect(tip(page, w), w).toHaveCount(1);
    await opens(page, isMobile, "For syncing your devices");
    // The Send buttons keep their own ? (not doubled).
    await expect(page.locator(".qtip")).toHaveCount(2);
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("Planner: ? on the signal badge, Offline map and Build maps now", async ({ page, log, isMobile }) => {
    const ride = await seedRide();
    await page.goto(SITE + `plan/?ride=${ride.id}`);
    await expect(tip(page, "preview the planner with no signal")).toHaveCount(1);
    // Tapping the ? on the badge doesn't switch to offline view.
    const before = await page.locator("#net").getAttribute("data-state");
    await tip(page, "preview the planner").locator(".qa-btn").click();
    await expect(tip(page, "preview the planner").locator(".qa-pop")).toBeVisible();
    expect(await page.locator("#net").getAttribute("data-state")).toBe(before);
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    for (const w of ["Select all routes", "Download all selected routes"]) await expect(tip(page, w)).toHaveCount(1);
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });
});

test("Live map: ? on the status, the key and the weather", async ({ page, log, isMobile }) => {
  await seedRide({ kind: "live" });
  await page.goto(SITE + "index.html");
  await expect(page.locator("#status-line")).toContainText("Riding");
  for (const w of ["Shows what the rider is doing", "Tracking turned off", "Not counted as ridden", "rider's last position"]) await expect(tip(page, w)).toHaveCount(1);
  await opens(page, isMobile, "Shows what the rider is doing");
  expectClean(log, { allowFailed: NORMAL_FAILS });
});

test.describe("Go somewhere", () => {
  test.use({ permissions: ["geolocation"], geolocation: { latitude: 44.2, longitude: -72.7 } });
  test("? on Ride style and the downloads", async ({ page, log, isMobile }) => {
    await page.goto(SITE + "go.html");
    for (const w of ["Which roads to prefer", "for your Garmin's turn prompts"]) await expect(tip(page, w)).toHaveCount(1);
    await page.locator("#q").fill("Testville");
    await page.locator("#search").evaluate((f) => f.requestSubmit());
    await page.locator("#results li").first().click();
    await expect(page.locator("#dl-trk")).toBeEnabled();
    await opens(page, isMobile, "Which roads to prefer");
    expectClean(log);
  });
});

// A tap outside an open box only closes it (Evan, 2026-12-30).
test.describe("a tap outside the box", () => {
  test.use({ who: "rider" });
  const press = async (page, isMobile, x, y) => (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const middle = async (loc) => { const b = await loc.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

  test("Base Camp: a link and the tab bar behind it only close it; the next tap works", async ({ page, isMobile }) => {
    await page.goto(SITE + "admin.html");
    const w = tip(page, "Only needed for changes"), pop = w.locator(".qa-pop");
    const heard = () => page.evaluate(() => window.heard);
    await page.evaluate(() => { window.heard = []; for (const t of ["pointerdown", "touchstart", "mousedown", "click"]) document.addEventListener(t, () => window.heard.push(t), true); });
    for (const behind of [page.locator('nav[aria-label="Tools"] a[href="guide/"]'), page.locator(".rs-tabs a", { hasText: "Map" })]) {
      if (!(await behind.isVisible())) continue;
      await w.locator(".qa-btn").evaluate((e) => e.scrollIntoView({ block: "center" }));
      await press(page, isMobile, ...(await middle(w.locator(".qa-btn"))));
      await expect(pop).toBeVisible();
      await page.evaluate(() => (window.heard = []));
      const at = await middle(behind);
      expect(await behind.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), at)).toBe(true);
      await press(page, isMobile, ...at);
      await expect(pop).toBeHidden();
      await page.waitForTimeout(600);
      expect(await heard()).toEqual([]);
      expect(page.url()).toContain("admin.html");
    }
    await press(page, isMobile, ...(await middle(page.locator('nav[aria-label="Tools"] a[href="guide/"]'))));
    await expect(page).toHaveURL(/guide\//);
  });

  test("another ? opens straight away, and a link in the box still works", async ({ page, isMobile }) => {
    await page.goto(SITE + "admin.html");
    const row = page.locator('.acct-key[data-key="cloudflare"]'), other = tip(page, "Only needed for changes");
    await expect(row.locator(".qa-btn")).toHaveCount(1);
    await other.locator(".qa-btn").evaluate((e) => e.scrollIntoView({ block: "center" }));
    await press(page, isMobile, ...(await middle(row.locator(".qa-btn"))));
    await expect(row.locator(".qa-pop")).toBeVisible();
    await press(page, isMobile, ...(await middle(other.locator(".qa-btn"))));
    await expect(row.locator(".qa-pop")).toBeHidden();
    await expect(other.locator(".qa-pop")).toBeVisible();
    await page.keyboard.press("Escape"); // its box covers the row
    await press(page, isMobile, ...(await middle(row.locator(".qa-btn"))));
    await press(page, isMobile, ...(await middle(row.locator(".qa-pop a"))));
    await expect(page).toHaveURL(/how-to\.html#cloudflare-key/);
  });

  test("a finger still scrolls the page, and the box stays", async ({ page, isMobile }) => {
    test.skip(!isMobile, "a finger");
    await page.goto(SITE + "admin.html");
    const w = tip(page, "Only needed for changes");
    await w.locator(".qa-btn").evaluate((e) => e.scrollIntoView({ block: "center" }));
    await press(page, true, ...(await middle(w.locator(".qa-btn"))));
    const before = await page.evaluate(() => scrollY);
    const cdp = await page.context().newCDPSession(page);
    const finger = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 200, y }] });
    await finger("touchStart", 250);
    for (let i = 1; i <= 10; i++) { await finger("touchMove", 250 + i * 20); await page.waitForTimeout(20); }
    await finger("touchEnd");
    expect(await page.evaluate(() => scrollY)).toBeLessThan(before - 100);
    await expect(w.locator(".qa-pop")).toBeVisible();
  });

  test("Workshop: the Send button's own ? too, and no drop-down or box gets picked", async ({ page, isMobile }) => {
    await seedRide();
    await page.goto(SITE + "routes.html");
    await expect(page.locator("#files")).not.toBeEmpty();
    await page.waitForLoadState("networkidle"); // the list fills in and moves things
    const w = page.locator(".qwrap", { has: page.locator("#btn-send") }), q = w.locator(".qtip"), pop = w.locator(".qpop");
    const go = () => (isMobile ? q.tap() : q.click()); // once it stands still
    await expect(async () => { if (!(await w.getAttribute("class")).includes("open")) await go(); await expect(w).toHaveClass(/open/, { timeout: 500 }); }).toPass();
    await expect(pop).toBeVisible();
    await page.evaluate(() => { const i = document.createElement("input"); i.id = "behind"; i.style.cssText = "position:fixed;left:10px;top:70px;z-index:99999"; document.body.append(i); });
    await press(page, isMobile, 40, 80);
    await expect(pop).toBeHidden();
    expect(await page.evaluate(() => document.activeElement.id)).not.toBe("behind");
    await page.waitForTimeout(600);
    await press(page, isMobile, 40, 80);
    expect(await page.evaluate(() => document.activeElement.id)).toBe("behind");
    // The ? itself still opens and closes it.
    await go();
    await expect(w).toHaveClass(/open/);
    await go();
    await expect(w).not.toHaveClass(/open/);
  });

  test("Live map: a tap or a drag on the map leaves the map alone", async ({ page, isMobile }) => {
    await seedRide({ kind: "live" });
    await page.goto(SITE + "index.html");
    const w = tip(page, "Shows what the rider is doing");
    await expect(page.locator("#status-line")).toContainText("Riding");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => { window.heard = 0; for (const t of ["pointerdown", "touchstart", "mousedown", "click"]) document.getElementById("map").addEventListener(t, () => window.heard++, true); });
    await press(page, isMobile, ...(await middle(w.locator(".qa-btn"))));
    await expect(w.locator(".qa-pop")).toBeVisible();
    const m = await page.locator("#map").boundingBox(), x = m.x + m.width / 2, y = m.y + m.height * 0.6;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y + 20, { steps: 4 }); await page.mouse.up();
    await expect(w).not.toHaveClass(/open/);
    expect(await page.evaluate(() => window.heard)).toBe(0);
    await page.waitForTimeout(600);
    await page.mouse.click(x, y);
    expect(await page.evaluate(() => window.heard)).toBeGreaterThan(0);
  });
});
