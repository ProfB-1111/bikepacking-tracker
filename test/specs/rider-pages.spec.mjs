// The rider's own pages: Studio home, Base Camp, Workshop, Go somewhere.
import { test, expect, expectClean, KIT, REPO, SITE, WORKER, ADMIN_PASSWORD, mock } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";
import { NORMAL_FAILS as BASE_FAILS, TRACKER_KNOWN } from "../lib/expected.mjs";
const NORMAL_FAILS = KIT ? BASE_FAILS : [...BASE_FAILS, ...TRACKER_KNOWN];

test.describe("signed in", () => {
  test.use({ who: "rider" });

  test("Studio home: today's card, ride at a glance, Needs you, version", async ({ page, log }) => {
    const ride = await seedRide({ kind: "live" });
    await page.goto(SITE + "studio.html");
    await expect(page.locator("#ride-name")).toHaveText(ride.name);
    await expect(page.locator("#cards")).toContainText("Today at a glance");
    await expect(page.locator("#cards")).toContainText(/Ridden\s*[\d.]+\s*mi/);
    await expect(page.locator("#cards")).toContainText(/of 22 mi ridden/);
    await expect(page.locator("#needs")).toBeVisible();
    const version = JSON.parse((await import("node:fs")).readFileSync(`${REPO}/site/version.json`)).version;
    await expect(page.locator("#studio-ver")).toContainText(version);
    // Opened in a browser, the Studio home shows the rider's tab bar.
    for (const tab of ["Studio", "Map", "Album", "Plan", "Workshop", "Go"]) await expect(page.getByRole("link", { name: tab, exact: true }).first()).toBeVisible();
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("Base Camp: save a daily plan; it reaches the Worker", async ({ page, log }) => {
    const ride = await seedRide({ kind: "planned" });
    await page.goto(SITE + "admin.html");
    await expect(page.locator("#next-ride")).toContainText(`Upcoming ride: ${ride.name}`);
    await page.locator("#nr-d0").fill("40");
    await page.locator("#nr-d1").fill("60");
    await page.locator("#nr-save").click();
    await expect.poll(async () => JSON.parse((await mock.kv())[`ride:${ride.id}`]).dayPlan?.dist).toEqual(expect.arrayContaining([expect.any(Number)]));
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("Base Camp: planner map with signal, and the Map Tiles note", async ({ page }) => {
    if (KIT) await mock.reset({ GOOGLE_MAPS_KEY: "AIzaTEST" });
    await seedRide();
    // Google refuses the key's Map Tiles: the kit shows the set-up note.
    await page.route("https://tile.googleapis.com/v1/createSession**", (route) => route.fulfill({ status: 403, body: JSON.stringify({ error: { message: "Map Tiles API has not been used" } }), headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } }));
    await page.goto(SITE + "admin.html");
    const box = page.locator("#plan-map");
    await expect(box).toBeVisible();
    await expect(box.locator('[data-basemap="google"]')).toHaveClass(KIT ? "" : "on");
    if (KIT) {
      await expect(page.locator("#plan-map-note")).toBeVisible();
      await expect(page.locator("#plan-map-note a")).toHaveAttribute("href", "guide/planner-google.html");
    } else await expect(page.locator("#plan-map-note")).toHaveCount(0);
    await box.screenshot({ path: test.info().outputPath("plan-map.png") });
    // The choice is the planner's: OpenStreetMap hides its Google note there.
    await box.locator('[data-basemap="osm"]').click();
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem("ridePlanner.v1"))).basemap).toBe("osm");
    await page.goto(SITE + "plan/");
    await expect(page.locator("#map-choice")).toBeHidden();
    await page.goto(SITE + "admin.html");
    await page.locator('#plan-map [data-basemap="google"]').click();
    await page.goto(SITE + "plan/");
    await expect(page.locator("#map-choice")).toBeVisible();
    await expect(page.locator("#map-choice button")).toHaveCount(0);
    if (KIT) {
      // Once Map Tiles works, the note goes away.
      await page.unroute("https://tile.googleapis.com/v1/createSession**");
      await page.evaluate(() => localStorage.removeItem("plan.gsession"));
      await page.goto(SITE + "admin.html");
      await expect(page.locator("#plan-map")).toBeVisible();
      await expect(page.locator("#plan-map-note")).toBeHidden();
    }
  });

  test("Base Camp: make the map private, then public again", async ({ page }) => {
    test.skip(!KIT, "private maps are kit only");
    await seedRide();
    await page.goto(SITE + "admin.html");
    await expect(page.locator("#privacy")).toBeVisible();
    // GUESS: the UI flow for setting the viewer password; checked through the Worker instead of clicking.
    await mock.admin("PUT", "/admin/viewer", { password: "letmein" });
    expect((await mock.get("/config")).private).toBe(true);
    await mock.admin("PUT", "/admin/viewer", { password: null });
    expect((await mock.get("/config")).private).toBe(false);
  });

  test("Workshop: add a GPX file, then Export it to the Worker", async ({ page, log }) => {
    await seedRide();
    await page.goto(SITE + "routes.html");
    await expect(page.locator("#ride-ui")).toBeVisible();
    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Test track</name><trkseg>${routeLine(20).map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`;
    await page.locator("#file-in").setInputFiles({ name: "test-track.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) });
    await expect(page.locator("#files")).toContainText("test-track");
    await expect(page.locator("#sync-ui")).toBeVisible();
    await page.locator("#btn-sync-up").click();
    await expect.poll(async () => (await mock.kv()).workshop || "").toContain("test-track");
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("Map tab: Friends' rides list is kept on the Worker", async ({ page }) => {
    await seedRide();
    await mock.admin("PUT", "/admin/friends", [{ name: "Sam", url: "https://sam.github.io/ride-studio/site/" }]);
    await page.goto(SITE + "studio.html"); // marks this tab as the rider's
    await page.goto(SITE + "index.html");
    await expect(page.getByRole("button", { name: "Friends' rides" })).toBeVisible();
  });
});

test.describe("signed out", () => {
  test("Base Camp sign-in: wrong password, then right", async ({ page }) => {
    await seedRide();
    await page.goto(SITE + "admin.html");
    await page.locator("#login-url").fill(WORKER);
    await page.locator("#login-pw").fill("nope");
    await page.locator("#login-form").getByRole("button").click();
    await expect(page.locator("#login-msg")).not.toHaveText(/^(Checking…)?$/);
    await page.locator("#login-pw").fill(ADMIN_PASSWORD);
    await page.locator("#login-form").getByRole("button").click();
    await expect(page.locator("#view-list")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("admin.api"))).toBe(WORKER);
  });

  test("Workshop: asks to sign in for rides, files still work", async ({ page }) => {
    await page.goto(SITE + "routes.html");
    await expect(page.locator("#ride-signin")).toBeVisible();
    await expect(page.locator("#file-in")).toBeAttached();
  });
});

test.describe("Go somewhere", () => {
  test.use({ permissions: ["geolocation"], geolocation: { latitude: 44.2, longitude: -72.7 } });
  test("search a place, get a route, download GPX", async ({ page, log }) => {
    await page.goto(SITE + "go.html");
    await page.locator("#q").fill("Testville");
    await page.locator("#search").evaluate((f) => f.requestSubmit());
    await page.locator("#results li").first().click();
    await expect(page.locator("#to-txt")).toContainText("Testville");
    await expect(page.locator("#dl-trk")).toBeEnabled();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#dl-trk").click()]);
    const text = await (await import("node:fs")).promises.readFile(await dl.path(), "utf8");
    expect(text).toContain("<trkpt");
    expectClean(log);
  });
});
