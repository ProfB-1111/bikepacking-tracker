// Place names stay readable over the route (Evan, 2027-01-02): the line goes
// under the names on the Planner, the Workshop, the live map, the Go page
// and the photo album.
import fs from "node:fs";
import path from "node:path";
import { test, expect, SITE, REPO, KIT, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

test.skip(!fs.existsSync(path.join(REPO, "site/js/map-names.js")), "this copy draws the line over the names");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };

async function planner(page, namesStatus = 200) {
  if (KIT) await mock.reset({ GOOGLE_MAPS_KEY: "AIzaTEST" });
  const ride = await seedRide(), tiles = { base: new Set(), names: new Set() };
  await page.route("https://tile.googleapis.com/v1/**", (route) => {
    const q = route.request(), u = new URL(q.url());
    if (q.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (u.pathname === "/v1/createSession") {
      const names = !!q.postDataJSON().overlay;
      if (names && namesStatus !== 200) return route.fulfill({ status: namesStatus, json: {}, headers: CORS });
      return route.fulfill({ json: { session: names ? "names" : "base", expiry: String(Math.floor(Date.now() / 1000) + 86400) }, headers: CORS });
    }
    tiles[u.searchParams.get("session")]?.add(u.pathname);
    return route.fulfill({ body: PNG, contentType: "image/png", headers: CORS });
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(SITE + `plan/?ride=${ride.id}`);
  await expect(page.locator("#g-attrib")).toBeVisible();
  await page.waitForTimeout(1500);
  return { tiles, errors };
}

test("planner: names are asked for only where the route runs", async ({ page }) => {
  const { tiles, errors } = await planner(page);
  expect(tiles.names.size).toBeGreaterThan(0);
  expect(tiles.names.size).toBeLessThan(tiles.base.size);
  for (const t of tiles.names) expect(tiles.base.has(t)).toBe(true);
  expect(errors).toEqual([]);
});

test("planner: Google's map still shows when it refuses the names", async ({ page }) => {
  const { tiles, errors } = await planner(page, 403);
  expect(tiles.base.size).toBeGreaterThan(0);
  expect(tiles.names.size).toBe(0);
  await expect(page.locator("#g-attrib")).toBeVisible();
  expect(errors).toEqual([]);
});

test("planner: squares without a route stay see-through", async ({ page }) => {
  const png = fs.readFileSync(path.join(REPO, "site/plan/plan.js"), "utf8").match(/BLANK = Uint8Array\.from\(atob\("([^"]+)"/)[1];
  await page.goto("about:blank");
  const px = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
    const c = new OffscreenCanvas(1, 1).getContext("2d");
    c.drawImage(img, 0, 0);
    return [...c.getImageData(0, 0, 1, 1).data];
  }, png);
  expect(px).toEqual([0, 0, 0, 0]);
});

// Workshop and live map: a stand-in with Google's panes, as in its 3.67.
const pane = (mapInside) => `(() => {
  const el = (z) => Object.assign(document.createElement("div"), { style: "z-index:" + z });
  const mapPane = el(100), overlayLayer = el(101), on = {}; let type = "terrain", list = [];
  if (${mapInside}) mapPane.appendChild(document.createElement("img"));
  window.google = { maps: {
    StyledMapType: function (s) { this.styles = s; },
    OverlayView: function () { this.setMap = () => {}; this.getPanes = () => ({ mapPane, overlayLayer }); },
    event: { addListenerOnce: (m, n, f) => { on[n] = f; } } } };
  const map = { getMapTypeId: () => type, addListener: (n, f) => { on[n] = f; },
    overlayMapTypes: { getAt: (i) => list[i], clear: () => { list = []; }, push: (x) => list.push(x) } };
  MapNames.above(map);
  const look = () => ({ under: +overlayLayer.style.zIndex < +mapPane.style.zIndex, layers: list.length, rules: list[0] && list[0].styles.length });
  const out = [look()];
  on.tilesloaded(); out.push(look());
  ["hybrid", "satellite", "roadmap"].forEach((t) => { type = t; on.maptypeid_changed(); out.push(look()); });
  return out;
})()`;
test("Google's map: lines go under the names once it has loaded", async ({ page }) => {
  await page.goto("about:blank");
  await page.addScriptTag({ path: path.join(REPO, "site/js/map-names.js") });
  expect(await page.evaluate(pane(false))).toEqual([
    { under: false, layers: 0, rules: undefined },
    { under: true, layers: 1, rules: 1 },
    { under: true, layers: 1, rules: 3 }, // satellite with names: white ones
    { under: true, layers: 0, rules: undefined }, // no names on the plain picture
    { under: true, layers: 1, rules: 1 },
  ]);
  // If Google ever moves its map into that pane, nothing is changed.
  for (const s of await page.evaluate(pane(true))) expect(s).toMatchObject({ under: false, layers: 0 });
});

test("every page with Google's map and a route loads the names", () => {
  for (const [html, js] of [["index.html", "map-init.js"], ["routes.html", "routes-page.js"], ["go.html", "go.js"], ["album.html", "album-page.js"]]) {
    const page = fs.readFileSync(path.join(REPO, "site", html), "utf8");
    expect(page.indexOf("js/map-names.js"), html).toBeGreaterThan(0);
    expect(page.indexOf("js/map-names.js"), html).toBeLessThan(page.indexOf(`js/${js}`));
    expect(fs.readFileSync(path.join(REPO, "site/js", js), "utf8"), js).toContain("MapNames.above(");
  }
});
