// Workshop: Google search on the map, marking a result as a POI, and sending
// one POI to the planner from its own card.
import fs from "node:fs";
import path from "node:path";
import { test, expect, SITE, REPO, KIT, mock } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";

test.use({ who: "rider" });
test.skip(!fs.readFileSync(path.join(REPO, "site/routes.html"), "utf8").includes("find-bar"), "this copy's Workshop has no search yet");

async function open(page) {
  if (KIT) await mock.reset({ GOOGLE_MAPS_KEY: "AIzaTEST" }); // a rider with a Google key
  await seedRide();
  await page.goto(SITE + "routes.html");
  await expect(page.locator("#ride-ui")).toBeVisible();
  const pts = routeLine(20), [lon, lat] = pts[10];
  const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="${lat}" lon="${lon}"><name>Water stop</name><sym>Drinking Water</sym></wpt><trk><name>Test track</name><trkseg>${pts.map(([o, a, e]) => `<trkpt lat="${a}" lon="${o}"><ele>${e}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`;
  await page.locator("#file-in").setInputFiles({ name: "test-track.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) });
  await expect(page.locator("#files")).toContainText("test-track");
  // Three places: two by the route, one far away.
  await page.evaluate(({ lat, lon }) => {
    const at = [["Joe's Bikes", 0.001], ["Spoke & Wheel", 0.004], ["Far Away Cycles", 0.5]];
    const g = google.maps;
    g.importLibrary = async () => ({ Place: { searchByText: async (req) => { window.__req = req; return { places: req.textQuery === "nothing" ? [] : at.map(([displayName, d]) => ({ displayName, formattedAddress: "1 Main St", location: new g.LatLng(lat + d, lon) })) }; } } });
  }, { lat, lon });
  await page.waitForTimeout(700);
  return { lat, lon };
}
const pois = (page) => page.evaluate(() => window.__workshop.pois.map((q) => ({ ...q })));
const planner = async (page) => page.evaluate(async () => {
  const id = document.getElementById("send-ride").value;
  const r = await fetch(`${localStorage.getItem("admin.api")}/admin/rides/${id}/notes`, { headers: { Authorization: `Bearer ${localStorage.getItem("admin.pw")}` } });
  return (await r.json()).notes.map((n) => n.title).sort();
});
async function search(page, text) {
  if (await page.locator("#find-bar").isHidden()) await page.locator("#btn-find").click();
  await page.locator("#find-q").fill(text);
  await page.locator("#find-q").press("Enter");
}
async function tapMiddle(page, dx = 0) {
  await page.waitForTimeout(600); // the map has stopped moving
  const b = await page.locator("#map").boundingBox();
  await page.mouse.click(b.x + b.width / 2 + dx, b.y + b.height / 2 - 45);
}

test("search, look through the results, mark one, send it to the planner", async ({ page }, info) => {
  await open(page);
  await search(page, "bike shop");
  const card = page.locator("#find-card");
  await expect(card).toContainText("Joe's Bikes");
  await expect(card).toContainText("from your route");
  await expect(card).toContainText("1 of 3");
  expect(await page.evaluate(() => window.__req.fields)).toEqual(["displayName", "formattedAddress", "location"]);
  await page.screenshot({ path: info.outputPath("results.png") });
  await page.waitForTimeout(500); // the stand-in map's zoom to the results ends (it would override the next move)
  await page.getByLabel("Next result").click();
  await expect(card).toContainText("Spoke & Wheel");
  await page.getByLabel("Previous result").click();
  await page.locator("#find-mark").click();
  await expect(card).toContainText("Tap the spot on the map");
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath("marking.png") });

  const dot = await page.locator('#map .leaflet-marker-icon[title="Joe\'s Bikes"]').boundingBox(), m = await page.locator("#map").boundingBox();
  expect(Math.abs(dot.x + dot.width / 2 - m.x - m.width / 2)).toBeLessThan(5);
  expect(Math.abs(dot.y + dot.height / 2 - m.y - m.height / 2 + 45)).toBeLessThan(5);
  // On the red dot itself: the tap counts as a tap on the map.
  await tapMiddle(page, 4);
  await expect.poll(async () => (await pois(page)).length).toBe(2);
  const q = (await pois(page))[1];
  expect(q).toMatchObject({ title: "bike shop", kind: "bike" });
  await expect(page.locator("#files")).not.toContainText("POIs_1"); // by the route: it belongs to the route
  // Nothing of Google's is kept: not the name, address or exact position.
  expect(JSON.stringify(await pois(page))).not.toMatch(/Joe|Main St/);
  expect(await page.evaluate((q) => q.lat === window.__workshop.pois[0].lat + 0.001, q)).toBe(false);

  const poi = page.locator(`.poi[data-id="${q.id}"]`);
  await poi.locator(".poi-title").fill("Tubes here");
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("card.png") });
  await poi.getByRole("button", { name: "Send to planner" }).click();
  await expect(page.locator("#toast")).toContainText(/"Tubes here" is in .*planner/);
  expect(await planner(page)).toEqual(["Tubes here"]); // only this one
});

test("sending one keeps the others; update, delete and Undo follow in the planner", async ({ page }) => {
  await open(page);
  await page.locator("#btn-send-notes").click();
  await expect(page.locator("#send-msg")).toContainText("Sent 1");
  await search(page, "campground");
  await page.locator("#find-mark").click();
  await tapMiddle(page);
  const id = (await pois(page))[1].id;
  const poi = page.locator(`.poi[data-id="${id}"]`);
  await poi.getByRole("button", { name: "Send to planner" }).click();
  await expect.poll(() => planner(page)).toEqual(["Water stop", "campground"]);

  await poi.locator(".pt").click();
  await poi.locator(".poi-title").fill("Camp by the river");
  await poi.getByRole("button", { name: "Update in planner" }).click();
  await expect.poll(() => planner(page)).toEqual(["Camp by the river", "Water stop"]);
  await poi.locator("button.x").click();
  await expect.poll(() => planner(page)).toEqual(["Water stop"]);
  await page.locator("#toast button").click();
  await expect.poll(() => planner(page)).toEqual(["Camp by the river", "Water stop"]);
});

test("a place far from every route goes in the ride's POI file", async ({ page }) => {
  await open(page);
  await search(page, "hostel");
  await page.getByLabel("Previous result").click(); // round to the last one
  await expect(page.locator("#find-card")).toContainText("Far Away Cycles");
  await page.locator("#find-mark").click();
  await tapMiddle(page);
  await expect(page.locator("#files")).toContainText("POI file · 1 POI");
  const q = (await pois(page))[1];
  expect(q.kind).toBe("lodging");
  await page.locator(`.poi[data-id="${q.id}"]`).getByRole("button", { name: "Send to planner" }).click();
  await expect.poll(() => planner(page)).toEqual(["hostel"]);
});

test("full screen: mark and send; cancel and close leave nothing behind", async ({ page }, info) => {
  await open(page);
  await page.locator("#btn-full").click();
  await page.waitForTimeout(500);
  await search(page, "nothing");
  await expect(page.locator("#find-msg")).toContainText("Nothing found");
  await search(page, "motel");
  await expect(page.locator("#fs-dash")).toBeHidden();
  await page.locator("#find-mark").click();
  await page.locator("#find-mark").click(); // Cancel
  await expect(page.locator("#find-card")).toContainText("Joe's Bikes");
  await tapMiddle(page, 60);
  expect((await pois(page)).length).toBe(1);
  await page.locator("#find-mark").click();
  await tapMiddle(page);
  await expect(page.locator("#fs-poi")).toBeVisible();
  await expect(page.locator("#find-card")).toBeHidden();
  await expect(page.locator("#fs-poi-name")).toHaveValue("motel");
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("full-panel.png") });
  await page.locator("#fs-poi-send").click();
  await expect.poll(() => planner(page)).toEqual(["motel"]);
  await expect(page.locator("#fs-poi")).toBeHidden();
  await page.getByLabel("Close search").click();
  await expect(page.locator("#find-card")).toBeHidden();
  await expect(page.locator("#fs-dash")).toBeVisible();
  await expect(page.locator('#map .leaflet-marker-icon[title="Joe\'s Bikes"]')).toHaveCount(0);
});

test("no signal: the POI stays here and it says so", async ({ page, network }) => {
  await open(page);
  await search(page, "hotel");
  await page.locator("#find-mark").click();
  await tapMiddle(page);
  const id = (await pois(page))[1].id;
  await network(false);
  await page.locator(`.poi[data-id="${id}"]`).getByRole("button", { name: "Send to planner" }).click();
  await expect(page.locator("#toast")).toContainText("no signal");
  expect((await pois(page)).length).toBe(2);
});

test("places on the other side of the world give way to ones on the map", async ({ page }) => {
  const at = await open(page);
  await page.evaluate(({ lat, lon }) => {
    const g = google.maps, asked = (window.__asked = []);
    const place = (displayName, a, o) => ({ displayName, formattedAddress: "", location: new g.LatLng(a, o) });
    const far = place("Far Camp", -43, 170), near = place("Near Camp", lat, lon);
    g.importLibrary = async () => ({ Place: { searchByText: async (q) => {
      const around = !!q.locationBias;
      asked.push(around ? "around" : "on the map");
      return { places: q.textQuery === "mixed" ? [far, near] : around ? [far] : q.textQuery === "byname" ? [] : [near] };
    } } });
  }, at);
  const card = page.locator("#find-card");
  for (const [text, name, asked] of [["mixed", "Near Camp", 1], ["camp", "Near Camp", 3], ["byname", "Far Camp", 5]]) {
    await search(page, text);
    await expect(card).toContainText(name);
    await expect(card).toContainText("1 of 1");
    expect(await page.evaluate(() => window.__asked.length)).toBe(asked);
  }
});
