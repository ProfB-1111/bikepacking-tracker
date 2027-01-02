// Planner: Google search on the map (Evan, 2027-01-02). Results only on Google's
// own map, and nothing Google finds is kept.
import fs from "node:fs";
import path from "node:path";
import { test, expect, SITE, REPO, KIT, mock, expectClean } from "../lib/site.mjs";
import { NORMAL_FAILS } from "../lib/expected.mjs";
import { seedRide } from "../lib/seed.mjs";

test.skip(!fs.existsSync(path.join(REPO, "site/plan/find.js")), "this copy's planner has no search yet");
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
const shot = async (page, n) => { if (process.env.PIC) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.PIC}-${n}-${test.info().project.name}.png` }); } };
const card = (page) => page.locator("#find-card");

async function open(page, answer) {
  if (KIT) await mock.reset({ GOOGLE_MAPS_KEY: "AIzaTEST" }); // a rider with a Google key
  const ride = await seedRide(), asked = [];
  const spot = (i, name, d) => ({ displayName: { text: name }, formattedAddress: "1 Main St, Testville", location: { latitude: ride.line[i][1] + d, longitude: ride.line[i][0] } });
  await page.route("https://places.googleapis.com/**", async (route) => {
    const q = route.request();
    if (q.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    asked.push({ body: q.postDataJSON(), mask: q.headers()["x-goog-fieldmask"] });
    const [status, json] = answer || [200, { places: [spot(10, "Joe's Diner Secretname", 0.002), spot(20, "Trail Cafe", 0), spot(25, "Far Grill", 0.3)] }];
    return route.fulfill({ status, json, headers: CORS });
  });
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  await expect(page.locator("#g-attrib")).toBeVisible();
  await page.waitForTimeout(800);
  return { ride, asked };
}
async function search(page, text) {
  if (await page.locator("#find").isHidden()) await page.locator("#btn-find").click();
  await page.locator("#find-q").fill(text);
  await page.locator("#find-q").press("Enter");
}

test("search, look through the results, tap the route by one to set A", async ({ page, log }) => {
  const { asked } = await open(page);
  await shot(page, "before");
  await search(page, "food");
  await expect(card(page)).toContainText("Joe's Diner");
  await expect(card(page)).toContainText(/0\.\d mi off the route, [\d.]+ mi along it/);
  await expect(card(page)).toContainText("1 of 3");
  expect(asked[0].mask).toBe("places.displayName,places.formattedAddress,places.location");
  expect(asked[0].body.textQuery).toBe("food");
  expect(asked[0].body.locationBias.rectangle.low.latitude).toBeLessThan(asked[0].body.locationBias.rectangle.high.latitude);
  await expect(page.locator(".find-pin")).toHaveCount(3);
  await shot(page, "results");
  // Google's logo and credits stay uncovered.
  const box = await page.locator("#find").boundingBox(), g = await page.locator("#g-attrib").boundingBox();
  expect(box.y + box.height).toBeLessThan(g.y);
  await page.getByLabel("Next result").click();
  await expect(card(page)).toContainText("Trail Cafe");
  await expect(card(page)).toContainText("0.0 mi off the route");
  await page.waitForTimeout(900);
  await shot(page, "picked");
  const pin = await page.locator(".find-pin.on").boundingBox();
  expect(pin.y).toBeGreaterThan(box.y + box.height); // not behind the card
  expect(await page.evaluate(() => window.__plan.a)).toBeNull();
  await page.mouse.click(pin.x + pin.width / 2, pin.y + pin.height / 2);
  const a = await page.evaluate(() => window.__plan.a);
  expect(a).toBeGreaterThan(0);
  // Nothing Google found is saved on the phone.
  const kept = await page.evaluate(async () => {
    let t = JSON.stringify(localStorage) + JSON.stringify(sessionStorage);
    for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) t += q.url;
    return t;
  });
  expect(kept).not.toContain("Secretname");
  expect(kept).not.toContain("Trail Cafe");
  expect(kept).not.toContain("places.googleapis.com");
  await page.getByLabel("Close search").click();
  await expect(page.locator(".find-pin")).toHaveCount(0);
  expect(await page.evaluate(() => window.__plan.a)).toBe(a);
  expectClean(log, { allowFailed: NORMAL_FAILS });
});

test("results go when the map changes to OpenStreetMap, and search waits for Google's map", async ({ page }) => {
  await open(page);
  await search(page, "food");
  await expect(page.locator(".find-pin")).toHaveCount(3);
  await page.locator("#find-close").click();
  await search(page, "food");
  await expect(page.locator(".find-pin")).toHaveCount(3);
  await page.evaluate(() => document.getElementById("net").click()); // offline view
  await expect(page.locator(".find-pin")).toHaveCount(0);
  await expect(page.locator("#find")).toBeHidden();
  await page.locator("#btn-find").click();
  await expect(page.locator("#find")).toBeHidden();
  await expect(page.locator("#toast")).toContainText("Search works on Google's map");
});

test("nothing found, and Google saying no", async ({ page }) => {
  const { asked } = await open(page, [200, {}]);
  await search(page, "zzz");
  await expect(page.locator("#find-msg")).toContainText("Nothing found");
  expect(asked).toHaveLength(1);
  await page.route("https://places.googleapis.com/**", (r) => r.fulfill({ status: 403, json: { error: { message: "Places API (New) has not been used" } }, headers: CORS }));
  await search(page, "food");
  await expect(page.locator("#find-msg")).toContainText("Google says: Places API (New) has not been used");
  await expect(card(page)).toBeHidden();
});

test("places on the other side of the world give way to ones on the map", async ({ page }) => {
  const { ride } = await open(page);
  const asked = [];
  const place = (name, latitude, longitude) => ({ displayName: { text: name }, formattedAddress: "", location: { latitude, longitude } });
  await page.route("https://places.googleapis.com/**", (r) => {
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
    const q = r.request().postDataJSON();
    const how = q.locationBias ? "around" : "on the map";
    asked.push(how);
    const far = place("Far Camp", -43, 170), near = place("Near Camp", ride.line[10][1], ride.line[10][0]);
    return r.fulfill({ json: { places: q.textQuery === "mixed" ? [far, near] : q.textQuery === "byname" ? (how === "around" ? [far] : []) : how === "around" ? [far] : [near] }, headers: CORS });
  });
  const names = () => page.locator(".find-pin").evaluateAll((l) => l.map((e) => e.title));
  await search(page, "mixed");
  await expect.poll(names).toEqual(["Near Camp"]);
  expect(asked).toEqual(["around"]);
  await search(page, "camp");
  await expect.poll(() => asked.length).toBe(3);
  await expect.poll(names).toEqual(["Near Camp"]);
  await search(page, "byname");
  await expect.poll(names).toEqual(["Far Camp"]);
});

test("no search button when Google refuses the key's Map Tiles", async ({ page }) => {
  if (KIT) await mock.reset({ GOOGLE_MAPS_KEY: "AIzaTEST" });
  const ride = await seedRide();
  await page.route("https://tile.googleapis.com/v1/createSession**", (r) => r.fulfill({ status: 403, json: { error: { message: "Map Tiles API has not been used" } }, headers: CORS }));
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  await expect(page.locator("#map-google-setup")).toBeVisible();
  await expect(page.locator("#btn-find")).toBeHidden();
});

test("kit: no search button without a Google key", async ({ page }) => {
  test.skip(!KIT, "the tracker always has a key");
  const ride = await seedRide();
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  await expect(page.locator("#route-tabs")).toContainText("main");
  await page.waitForTimeout(500);
  await expect(page.locator("#btn-find")).toBeHidden();
});
