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

  test("Planner: Google's map with signal, or the Map Tiles set-up note", async ({ page }) => {
    if (KIT) await mock.reset({ GOOGLE_MAPS_KEY: "AIzaTEST" });
    const ride = await seedRide();
    // No toggle anywhere: Base Camp has no planner map setting.
    await page.goto(SITE + "admin.html");
    await expect(page.locator("#ride-cards")).toContainText(ride.name);
    await expect(page.locator("#plan-map")).toHaveCount(0);
    // Google refuses the key's Map Tiles: the planner offers the guide.
    await page.route("https://tile.googleapis.com/v1/createSession**", (route) => route.fulfill({ status: 403, body: JSON.stringify({ error: { message: "Map Tiles API has not been used" } }), headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } }));
    await page.goto(SITE + `plan/?ride=${ride.id}`);
    const box = page.locator("#map-choice");
    await expect(page.locator("#map-google-setup")).toBeVisible();
    await expect(page.locator("#map-google-setup")).toHaveText("*Google maps is now available for online planner use. Click here to get it set up.");
    await expect(page.locator("#map-google-setup a")).toHaveAttribute("href", "../guide/planner-google.html");
    await expect(page.locator("#map-google-on")).toBeHidden();
    await expect(box.locator("button")).toHaveCount(0);
    await box.screenshot({ path: test.info().outputPath("map-setup.png") });
    // Map Tiles set up: Google's map by itself, and the usual note.
    await page.unroute("https://tile.googleapis.com/v1/createSession**");
    await page.reload();
    await expect(page.locator("#map-google-on")).toBeVisible();
    await expect(page.locator("#map-google-setup")).toBeHidden();
    await expect(page.locator("#g-attrib")).toBeVisible();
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

  test("Workshop: a new POI's Save button closes its card", async ({ page, log }) => {
    await seedRide();
    await page.goto(SITE + "routes.html");
    await expect(page.locator("#ride-ui")).toBeVisible();
    await page.locator("#btn-add-poi").click();
    await page.locator("#map").click({ position: { x: 60, y: 60 } });
    const card = page.locator(".poi.open");
    await expect(card).toHaveCount(1);
    await card.locator(".poi-title").fill("Water tap");
    await card.locator("textarea").fill("Behind the church");
    // Tapped straight from the field being typed in: one tap is enough.
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".poi.open")).toHaveCount(0);
    await expect(page.locator(".poi-edit")).toHaveCount(0);
    await expect(page.locator("#toast")).toContainText('Saved "Water tap"');
    await expect(page.locator(".poi .pt b").first()).toHaveText("Water tap");
    // Still there after a reload.
    await page.reload();
    await expect(page.locator(".poi .pt b").first()).toHaveText("Water tap");
    await page.locator(".poi .pt").first().click();
    await expect(page.locator(".poi.open textarea")).toHaveValue("Behind the church");
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("Workshop: the ? next to the Send buttons explains them (hover and tap)", async ({ page, log, isMobile }) => {
    await seedRide();
    await page.goto(SITE + "routes.html");
    await expect(page.locator("#send-form")).toBeVisible();
    const tip = page.locator("#tip-send"), notesTip = page.locator("#tip-send-notes");
    await expect(tip).toBeHidden();
    const q = page.locator(".qwrap", { has: page.locator("#btn-send") }).locator(".qtip");
    if (isMobile) await q.tap(); else await q.hover();
    await expect(tip).toBeVisible();
    await expect(tip).toContainText("main route");
    await page.locator("#send-target").selectOption("new:alt");
    await expect(tip).toContainText("alternate");
    // Tap: opens, a tap elsewhere closes.
    await page.locator(".qwrap", { has: page.locator("#btn-send-notes") }).locator(".qtip").click();
    await expect(notesTip).toBeVisible();
    await expect(notesTip).toContainText("offline");
    await page.locator("h2").first().click();
    await expect(notesTip).toBeHidden();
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

  test("a follower sees no Add to ride", async ({ page }) => {
    await seedRide({ kind: "live" });
    await findRoute(page);
    await expect(page.locator("#add")).toBeHidden();
  });
});

async function findRoute(page) {
  await page.goto(SITE + "go.html");
  await page.locator("#q").fill("Testville");
  await page.locator("#search").evaluate((f) => f.requestSubmit());
  await page.locator("#results li").first().click();
  await expect(page.locator("#dl-trk")).toBeEnabled();
}

test.describe("Go somewhere, signed in", () => {
  test.use({ who: "rider", permissions: ["geolocation"], geolocation: { latitude: 44.2, longitude: -72.7 } });
  const routesOf = async (id) => (await mock.admin("GET", `/rides/${id}`)).routes;

  test("Add to ride: straight onto the Workshop's ride, once, with Undo", async ({ page, log }) => {
    await seedRide({ kind: "live" });
    const ride = await seedRide({ kind: "planned", name: "SystemsTest" });
    await page.addInitScript((id) => localStorage.setItem("workshop.ride", id), ride.id);
    await findRoute(page);
    const btn = page.locator("#btn-add");
    await expect(btn).toHaveText("Add to SystemsTest");
    await expect(page.locator("#add-role")).toHaveValue("alt");
    await page.locator("#fname").fill("Bike_shop");
    await btn.click();
    await expect(page.locator("#add-msg")).toContainText('"Bike shop" is on SystemsTest as an alternate route, with a copy in the Workshop.');
    await expect(btn).toBeDisabled();
    const added = (await routesOf(ride.id)).filter((r) => r.name === "Bike shop");
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ role: "alt", visible: true, hasEle: true });
    await page.locator("#add-msg button", { hasText: "Undo" }).click();
    await expect(page.locator("#add-msg")).toContainText("Took");
    expect((await routesOf(ride.id)).some((r) => r.name === "Bike shop")).toBe(false);
    await expect(btn).toBeEnabled();
    await expect(page.locator("#add-msg")).not.toContainText("remove it there");
    // Undone: nothing waits for the Workshop.
    await page.goto(SITE + `routes.html?ride=${ride.id}`);
    await expect(page.locator("#ride-facts")).toContainText("0 files here");
    await expect(page.locator(".file")).toHaveCount(0);
    expectClean(log);
  });

  test("Add to ride: a copy lands in the Workshop, on that ride only, also in one that's already open", async ({ page, context }) => {
    const ride = await seedRide({ kind: "live", name: "SystemsTest" });
    const other = await seedRide({ kind: "planned", name: "Other ride" });
    const shop = await context.newPage();
    await shop.goto(SITE + `routes.html?ride=${ride.id}`);
    await expect(shop.locator("#ride-facts")).toContainText("0 files here");
    await page.bringToFront();
    await findRoute(page);
    await page.locator("#fname").fill("Bike_shop");
    await page.locator("#btn-add").click();
    await expect(page.locator("#add-msg")).toContainText("with a copy in the Workshop");
    await shop.bringToFront();
    await shop.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(shop.locator(".file")).toHaveCount(1);
    await expect(shop.locator(".file")).toContainText("Bike_shop");
    await expect(shop.locator("#ride-facts")).toContainText("1 file here");
    await shop.reload(); // kept, and not taken in twice
    await expect(shop.locator("#ride-facts")).toContainText("1 file here");
    await expect(shop.locator(".file")).toHaveCount(1);
    await shop.locator("#send-ride").selectOption(other.id);
    await expect(shop.locator(".file")).toHaveCount(0);
  });

  test("Add to ride: a ride with no route yet gets it as the main route; another ride can be picked", async ({ page }) => {
    const live = await seedRide({ kind: "live", name: "Live one" });
    const empty = await mock.admin("POST", "/admin/rides", { name: "Empty ride", startDate: "2030-01-01" });
    await findRoute(page);
    await expect(page.locator("#btn-add")).toHaveText("Add to Live one");
    await page.locator("#add-ride").selectOption(empty.id);
    await expect(page.locator("#btn-add")).toHaveText("Add to Empty ride");
    await expect(page.locator("#add-role")).toHaveValue("main");
    await page.locator("#btn-add").click();
    await expect(page.locator("#add-msg")).toContainText("as a main route");
    expect(await routesOf(empty.id)).toHaveLength(1);
    expect(await routesOf(live.id)).toHaveLength(2);
  });
});
