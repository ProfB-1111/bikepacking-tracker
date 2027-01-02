// Playwright fixture: serves the repo as if it were on GitHub Pages, sends the
// Worker address to the mock Worker, serves the map libraries from
// node_modules and fakes the other outside services. Collects page errors,
// failed requests and calls nobody stubbed, so each test can check them.
import { test as base, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG, openMeteo, photon, brouter } from "./fakes.mjs";
import { googleMapsJs } from "./google-standin.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// The checkout to test: this repo by default, or RS_REPO=/path/to/other/checkout.
export const REPO = path.resolve(process.env.RS_REPO || path.resolve(HERE, "../.."));
const MODULES = path.resolve(HERE, "../node_modules");

// Which copy: the kit has site/settings.js; Evan's tracker reads data/trips.json instead.
export const KIT = fs.existsSync(path.join(REPO, "site/settings.js"));
const REPO_NAME = KIT ? "ride-studio" : "bikepacking-tracker";
export const ORIGIN = "https://testrider.github.io";
export const BASE = `${ORIGIN}/${REPO_NAME}/`;
export const SITE = `${BASE}site/`;
export const WORKER = "https://ride-studio.testrider.workers.dev";
// Worker addresses written into the tracker's pages (studio-home.js, plan.js): also sent to the mock,
// so tests never touch the real Worker.
const WORKER_ALIASES = ["https://bikepacking-feed.benej435.workers.dev"];
export const MOCK = `http://127.0.0.1:${process.env.MOCK_PORT || 8787}`;
export const ADMIN_PASSWORD = "test-admin-pw"; // the mock's, see mock/server.mjs

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".pmtiles": "application/octet-stream", ".gpx": "application/gpx+xml", ".txt": "text/plain" };

// What the rider's settings.js says once setup is done.
const SETTINGS_JS = `window.TRACKER_SETTINGS = { workerUrl: "${WORKER}", mapshareId: "testrider" };\n`;

function fromDisk(route, file) {
  if (!file.startsWith(REPO) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: "Not found" });
  return route.fulfill({ status: 200, body: fs.readFileSync(file), headers: { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" } });
}

// cdn.jsdelivr.net/npm/<pkg>@<ver>/<file> → node_modules/<pkg>/<file>
function jsdelivr(route, url) {
  const m = /^\/npm\/((?:@[^/]+\/)?[^@/]+)@[^/]+\/(.+)$/.exec(url.pathname);
  if (!m) return route.fulfill({ status: 404 });
  const file = path.join(MODULES, m[1], m[2]);
  if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: `not in node_modules: ${m[1]}/${m[2]}` });
  return route.fulfill({ body: fs.readFileSync(file), headers: { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Access-Control-Allow-Origin": "*" } });
}

const jsonBody = (route, body) => route.fulfill({ body: JSON.stringify(body), headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });

export async function installRoutes(context, log) {
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const host = url.hostname;
    // No signal: Chromium's offline mode doesn't stop routed requests, so refuse them here too.
    if (log.offline) return route.abort("internetdisconnected");
    // Weak signal: the phone says "online", but no request is ever answered.
    if (log.weak) return;
    if (url.origin === ORIGIN) {
      let p = decodeURIComponent(url.pathname);
      if (!p.startsWith(`/${REPO_NAME}/`)) return route.fulfill({ status: 404 });
      p = p.slice(REPO_NAME.length + 2);
      if (p === "" || p.endsWith("/")) p += "index.html";
      if (p === "site/settings.js" && KIT) return route.fulfill({ body: SETTINGS_JS, headers: { "Content-Type": "text/javascript" } });
      // Tracker: the Worker address comes from data/trips.json → feedProxy.
      if (p === "data/trips.json" && !KIT) {
        const real = JSON.parse(fs.readFileSync(path.join(REPO, p), "utf8"));
        return route.fulfill({ body: JSON.stringify({ ...real, feedProxy: WORKER, trips: [] }), headers: { "Content-Type": "application/json", "Cache-Control": "no-cache" } });
      }
      return fromDisk(route, path.join(REPO, p));
    }
    if (url.origin === WORKER || WORKER_ALIASES.includes(url.origin)) {
      let res;
      try {
        res = await route.fetch({ url: MOCK + url.pathname + url.search });
      } catch (e) {
        return route.abort("connectionrefused").catch(() => {});
      }
      // The page may have moved on (navigation, aborted fetch) while the mock answered.
      return route.fulfill({ response: res, headers: { ...res.headers(), "access-control-allow-origin": "*" } }).catch(() => {});
    }
    if (host === "cdn.jsdelivr.net") return jsdelivr(route, url);
    // Base Camp's update check reads the kit's release version: answer with this checkout's.
    if (host === "raw.githubusercontent.com" && url.pathname.endsWith("/site/version.json")) return fromDisk(route, path.join(REPO, "site/version.json"));
    if (host === "raw.githubusercontent.com" && url.pathname.endsWith("/site/changes.json")) return fromDisk(route, path.join(REPO, "site/changes.json"));
    if (host === "api.open-meteo.com") return jsonBody(route, openMeteo(url));
    if (host === "photon.komoot.io") return jsonBody(route, photon);
    if (host === "brouter.de") return jsonBody(route, brouter(url));
    if (/(^|\.)tile\.openstreetmap\.org$|opentopomap\.org$|cyclosm|tile\.thunderforest|basemaps\.cartocdn/.test(host)) return route.fulfill({ body: PNG, headers: { "Content-Type": "image/png", "Access-Control-Allow-Origin": "*" } });
    if (host === "protomaps.github.io") {
      if (url.pathname.endsWith(".png")) return route.fulfill({ body: PNG, headers: { "Content-Type": "image/png", "Access-Control-Allow-Origin": "*" } });
      if (url.pathname.endsWith(".json")) return jsonBody(route, {});
      return route.fulfill({ body: "", headers: { "Content-Type": "application/x-protobuf", "Access-Control-Allow-Origin": "*" } });
    }
    // Tracker pages load Google Maps with their own key: a Leaflet stand-in instead.
    if (host === "maps.googleapis.com" && url.pathname === "/maps/api/js") return route.fulfill({ body: googleMapsJs(url), headers: { "Content-Type": "text/javascript" } });
    // Google's map in the planner (Map Tiles API): a session, blank tiles, credits.
    if (host === "tile.googleapis.com") {
      if (url.pathname === "/v1/createSession") return jsonBody(route, { session: "test-session", expiry: String(Math.floor(Date.now() / 1000) + 86400), tileWidth: 256, tileHeight: 256, imageFormat: "png" });
      if (url.pathname.startsWith("/v1/2dtiles/")) return route.fulfill({ body: PNG, headers: { "Content-Type": "image/png", "Access-Control-Allow-Origin": "*" } });
      if (url.pathname === "/tile/v1/viewport") return jsonBody(route, { copyright: "Map data ©2026 Google" });
    }
    // The planner's Google search (Places). Specs that use it answer for themselves.
    if (host === "places.googleapis.com") return jsonBody(route, { places: [] });
    if (host === "maps.gstatic.com") return route.fulfill({ body: PNG, headers: { "Content-Type": "image/png" } });
    if (host === "fonts.googleapis.com" || host === "fonts.gstatic.com") return route.fulfill({ body: "", headers: { "Content-Type": "text/css" } });
    if (url.protocol === "data:" || url.protocol === "blob:") return route.continue();
    log.unexpected.push(`${req.method()} ${req.url()}`);
    return route.abort("blockedbyclient");
  });
}

// Talk to the mock Worker directly (seeding, inspecting KV).
export const mock = {
  async reset(env) { await call("POST", "/__mock/reset", { env, clock: clockShift }); },
  async pings(list) { await call("PUT", "/__mock/pings", list); },
  // The Worker's clock forward, e.g. to when it counts votes again.
  async later(seconds) { await call("POST", "/__mock/later", { seconds }); },
  async lag(on) { await call("POST", "/__mock/lag", { on }); },
  async deploy() { await call("POST", "/__mock/deploy"); },
  async kv() { return call("GET", "/__mock/kv"); },
  async meta() { return call("GET", "/__mock/meta"); },
  async calls() { return call("GET", "/__mock/calls"); },
  admin: (method, p, body) => call(method, p, body, { Authorization: `Bearer ${ADMIN_PASSWORD}` }),
  get: (p) => call("GET", p),
};

async function call(method, p, body, headers = {}) {
  const res = await fetch(MOCK + p, { method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p} → ${res.status} ${text}`);
  try { return JSON.parse(text); } catch { return text; }
}

// A fixed time of day (test.use({ hour: 15 })), for tests whose made-up ride began
// an hour or two ago: just after midnight that ride would span two days. The
// clocks of the test, the pages and the mock Worker all go back to the last time
// it was that hour in New York (where the test rides are), and run on from there.
const RealDate = Date;
let clockShift = 0;
function shiftDate(shift) {
  const Real = globalThis.Date;
  globalThis.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); }
    static now() { return Real.now() + shift; }
  };
}
function sinceHour(hour) {
  const [h, m] = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(RealDate.now()).filter((p) => p.type !== "literal").map((p) => Number(p.value));
  return ((h - hour) * 60 + m + 1440) % 1440 * 60e3;
}

export const test = base.extend({
  // Set to 0-23 for a fixed time of day (above).
  hour: [null, { option: true }],
  clock: [async ({ hour }, use) => {
    if (hour === null) return use(0);
    clockShift = -sinceHour(hour);
    shiftDate(clockShift);
    try { await use(clockShift); } finally { globalThis.Date = RealDate; clockShift = 0; }
  }, { auto: true }],
  // Per-test record of what went wrong in the browser.
  log: async ({}, use) => { await use({ errors: [], failed: [], unexpected: [], console: [], offline: false, weak: false }); },
  // The signal: network(false) = none, network("weak") = "online" but nothing answers, network(true) = back.
  network: async ({ context, log }, use) => {
    await use(async (on) => { log.offline = !on; log.weak = on === "weak"; await context.setOffline(!on); });
  },
  // Set to true in a test (test.use) to mimic an installed app (iPhone's navigator.standalone).
  standalone: [false, { option: true }],
  // Set to "rider" (signed in to Base Camp) or "follower".
  who: ["follower", { option: true }],
  context: async ({ context, log, standalone, who, clock }, use) => {
    await installRoutes(context, log);
    if (clock) await context.addInitScript(shiftDate, clock);
    await context.addInitScript(({ standalone, who, pw, worker }) => {
      if (standalone) Object.defineProperty(navigator, "standalone", { get: () => true });
      // What Base Camp's sign-in stores (admin.js).
      if (who === "rider" && location.origin !== "null") { try { localStorage.setItem("admin.api", worker); localStorage.setItem("admin.pw", pw); } catch (e) {} }
    }, { standalone, who, pw: ADMIN_PASSWORD, worker: WORKER });
    await use(context);
  },
  page: async ({ page, log }, use) => {
    page.on("pageerror", (e) => log.errors.push(`${page.url()}: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") log.console.push(`${page.url()}: ${m.text()}`); });
    page.on("response", (r) => { if (r.status() >= 400 && !/__mock/.test(r.url())) log.failed.push(`${r.status()} ${r.url()}`); });
    await use(page);
  },
  // Every test starts with an empty Worker.
  mockReset: [async ({ clock }, use) => { await mock.reset(); await use(); }, { auto: true }],
});

// The standard end-of-test check: no script errors, no 404s, nothing reached the real internet.
export function expectClean(log, { allowFailed = [], allowConsole = [] } = {}) {
  const ok = (list, allow) => list.filter((x) => !allow.some((a) => (a instanceof RegExp ? a.test(x) : x.includes(a))));
  expect.soft(log.errors, "page errors").toEqual([]);
  expect.soft(ok(log.failed, allowFailed), "failed requests").toEqual([]);
  expect.soft(log.unexpected, "unstubbed outside calls").toEqual([]);
  return { console: ok(log.console, allowConsole) };
}

export { expect };
