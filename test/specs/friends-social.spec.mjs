// Friends' rides: a friend's own pages in a frame inside this rider's Studio,
// with the friend's own Worker. Messages, kudos and votes there go to the friend.
// FRIEND_REPO=/path/to/checkout: the friend runs that copy instead (say, one
// without messages); then only "opens as before" is checked.
import { test, expect, SITE, KIT, REPO, mock } from "../lib/site.mjs";
import { drivePhotos, FOLDER } from "../lib/photos.mjs";
import { routeLine } from "../lib/seed.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

test.use({ who: "rider", standalone: true });
const COPY = process.env.FRIEND_REPO || REPO;
const NEW = fs.existsSync(path.join(COPY, "site/js/social.js"));
const PORT = Number(process.env.MOCK_PORT || 8787) + 50, THEIRS = `http://127.0.0.1:${PORT}`;
const HOME = "https://sam.github.io", WORKER = "https://ride-studio.sam.workers.dev";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let server;
test.beforeAll(async () => {
  server = spawn("node", [fileURLToPath(new URL("../mock/server.mjs", import.meta.url))], { env: { ...process.env, PORT: String(PORT), RS_REPO: COPY }, stdio: "ignore" });
  await expect.poll(() => fetch(`${THEIRS}/__mock/kv`).then((r) => r.status).catch(() => 0)).toBe(200);
});
test.afterAll(() => server?.kill());

const call = async (method, p, body) => { const r = await fetch(THEIRS + p, { method, headers: { Authorization: "Bearer test-admin-pw" }, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json(); };
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
let ride;
test.beforeEach(async ({ context }) => {
  await call("POST", "/__mock/reset", {});
  const start = Date.now() - 3 * 3600e3;
  ride = await call("POST", "/admin/rides", { name: "Sam's Loop", startUtc: iso(start), startDate: iso(start).slice(0, 10), intervalMin: 10, photosFolderId: FOLDER });
  await call("PUT", "/__mock/pings", routeLine().slice(0, 18).map((c, i) => ({ t: iso(start + i * 600e3), lon: c[0], lat: c[1], ele: c[2] })));
  await drivePhotos(context, [0, 1, 2].map((i) => ({ id: `sams-photo-${i}00`, t: start + (i + 2) * 1200e3 })));
  await context.route(`${HOME}/**`, (r) => {
    let p = new URL(r.request().url()).pathname.replace("/ride-studio/", "");
    if (p.endsWith("/")) p += "index.html";
    if (p === "site/settings.js") return r.fulfill({ body: `window.TRACKER_SETTINGS = { workerUrl: "${WORKER}" };`, contentType: "text/javascript" });
    const file = path.join(COPY, p);
    if (!fs.existsSync(file)) return r.fulfill({ status: 404 });
    if (p === "data/trips.json") return r.fulfill({ json: { feedProxy: WORKER, trips: [] } });
    return r.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || "application/octet-stream" });
  });
  await context.route(`${WORKER}/**`, async (r) => { const u = new URL(r.request().url()); try { await r.fulfill({ response: await r.fetch({ url: THEIRS + u.pathname + u.search }) }); } catch (e) { /* the page has gone on */ } });
  await mock.admin("PUT", "/admin/friends", [{ name: "Sam", url: `${HOME}/ride-studio/site/` }]);
});

async function openFriend(page) {
  await page.goto(SITE);
  await page.evaluate(() => sessionStorage.setItem("rs.app", "rider"));
  await page.goto(SITE);
  await page.getByRole("button", { name: "Friends' rides" }).click();
  await page.locator(".fm-pick").filter({ hasText: "Sam" }).click();
  return page.frameLocator(".fm-view iframe");
}
const bar = async (f, info) => { if (info.project.name === "desktop") await f.locator("#msgs-bar").click(); };

test("a friend's messages, kudos and votes, from inside Studio", async ({ page, log }, info) => {
  test.skip(!NEW, "the friend's copy doesn't have them");
  const f = await openFriend(page);
  await expect(f.locator("#ride-name")).toHaveText("Sam's Loop");
  await bar(f, info);
  await expect(f.locator("#msgs-name")).toBeVisible(); // a visitor there, not the rider
  await f.locator("#msgs-name").fill("Kim");
  await f.locator("#msgs-text").fill("Go Sam!");
  await f.locator("#msgs-send").click();
  await expect(f.locator(".msg")).toContainText("Go Sam!");
  await f.locator("#msgs-kudos").click();
  await expect(f.locator("#msgs-kudos")).toContainText("· 1");
  await f.locator("#favorites .heart").first().click();
  await page.locator(".fm-bar .mine").click(); // away at once: the vote still goes
  await call("POST", "/__mock/later", { seconds: 120 });
  await expect.poll(async () => { await call("POST", "/__mock/later", { seconds: 120 }); const d = await call("GET", `/rides/${ride.id}/social`); return [d.messages.map((m) => `${m.name}: ${m.text}`), Object.values(d.kudos), Object.values(d.votes)]; }).toEqual([["Kim: Go Sam!"], [1], [1]]);
  expect(Object.keys(await mock.kv()).filter((k) => /^(s:|social:|posts:)/.test(k))).toEqual([]); // nothing on the rider's own

  // Remembered the next time, on the map, in the album and on their Rides page.
  const g = await openFriend(page);
  await bar(g, info);
  await expect(g.locator("#msgs-as")).toContainText("Posting as Kim");
  await expect(g.locator("#msgs-kudos")).toHaveAttribute("aria-pressed", "true");
  await expect(g.locator('#favorites .heart[aria-pressed="true"]')).toHaveCount(1);
  await page.locator('.fm-bar [data-k="album"]').click();
  await expect(g.locator("#vote .heart")).toBeVisible();
  await g.locator("#vote .heart").click();
  await expect(g.locator("#vote .heart")).toHaveAttribute("aria-pressed", /true|false/);
  await g.locator(".rides-link").click();
  await expect(g.locator(".now a")).toContainText("Sam's Loop");
  await page.locator('.fm-bar [data-k="album"]').click(); // back from there
  await expect(g.locator("#stage")).toBeVisible();
  expect(log.errors).toEqual([]);
});

test("a browser that stores nothing for a page inside another: still works, name kept while it's open", async ({ page, log, context }, info) => {
  test.skip(!NEW, "the friend's copy doesn't have them");
  await context.addInitScript(() => { if (location.host === "sam.github.io") for (const k of ["localStorage", "sessionStorage"]) Object.defineProperty(window, k, { get() { throw new DOMException("denied", "SecurityError"); } }); });
  const f = await openFriend(page);
  await bar(f, info);
  await f.locator("#msgs-name").fill("Kim");
  await f.locator("#msgs-text").fill("Hello");
  await f.locator("#msgs-send").click();
  await expect(f.locator(".msg")).toContainText("Hello");
  await expect(f.locator("#msgs-as")).toContainText("Posting as Kim");
  await f.locator("#favorites .heart").first().click();
  await expect(f.locator("#favorites .heart").first()).toHaveText("1");
  await expect.poll(async () => Object.values(await call("GET", "/__mock/kv")).length).toBeGreaterThan(0);
  expect(log.errors).toEqual([]);
});

test("the friend's map and album open", async ({ page, log }) => {
  const f = await openFriend(page);
  await expect(f.locator("body")).toContainText("Sam's Loop");
  await expect(f.locator("#status-line")).toContainText(/Riding|Done|update/);
  if (!NEW) await expect(f.locator("#messages")).toHaveCount(0);
  await page.locator('.fm-bar [data-k="album"]').click();
  await expect(f.locator("#count")).toHaveText("3 / 3");
  await page.locator('.fm-bar [data-k="map"]').click();
  await expect(f.locator("#status-line")).toContainText(/Riding|Done|update/);
  expect(log.errors).toEqual([]);
});

test("Feedback: there for a rider looking in from Friends' rides, not on the same page opened by its link", async ({ page, context, log }, info) => {
  test.skip(!fs.readFileSync(path.join(COPY, "site/js/feedback-button.js"), "utf8").includes("framed"), "the friend's copy doesn't have it");
  let sent = null;
  await context.route("https://ride-studio-feedback.benej435.workers.dev/**", (r) => { if (r.request().method() === "POST") sent = r.request().postDataJSON(); return r.fulfill({ json: { number: 1, url: "https://github.com/ProfB-1111/ride-studio/issues/1" }, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } }); });
  const f = await openFriend(page);
  await expect(f.locator("aside.sidebar > .rs-fb-foot")).toHaveCount(1);
  if (process.env.SHOTS) { await f.locator(".rs-fb-btn").scrollIntoViewIfNeeded(); await page.waitForTimeout(800); await page.screenshot({ path: `${process.env.SHOTS}/map-${info.project.name}.png` }); }
  await page.locator('.fm-bar [data-k="album"]').click();
  await expect(f.locator("#count")).toHaveText("3 / 3");
  // The button takes nothing from the photo: same size with it and without it.
  const heights = await f.locator("#stage").evaluate((el) => {
    const h = () => Math.round(el.getBoundingClientRect().height), foot = document.querySelector(".rs-fb-foot"), html = document.documentElement;
    const withIt = h();
    foot.style.display = "none"; html.classList.remove("rs-fb-on");
    const without = h();
    foot.style.display = ""; html.classList.add("rs-fb-on");
    return { withIt, without };
  });
  expect(heights.withIt).toBeGreaterThanOrEqual(heights.without);
  if (process.env.SHOTS) { await page.waitForTimeout(800); await page.screenshot({ path: `${process.env.SHOTS}/album0-${info.project.name}.png` }); await f.locator(".rs-fb-btn").scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/album-${info.project.name}.png` }); }
  await f.locator(".rs-fb-btn").click();
  await f.locator("dialog.rs-fb textarea").fill("Photos look tiny");
  await f.locator("[data-shot]").click();
  await expect(f.locator("dialog.rs-fb .msg")).toContainText("Maps can come out blank", { timeout: 20000 });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/form-${info.project.name}.png` });
  await f.locator("[data-send]").click();
  await expect(f.locator("dialog.rs-fb .msg")).toContainText("Sent, thank you");
  expect(sent).toMatchObject({ kind: "bug", text: "Photos look tiny", page: "Photo album" });
  expect(sent.details.Where).toContain("Friends' rides");
  expect(sent.image).toMatch(/^data:image\/jpeg/);

  // The public link, for everyone else.
  const pub = await context.newPage();
  for (const p of ["", "album.html", "rides.html"]) {
    await pub.goto(`${HOME}/ride-studio/site/${p}`);
    await pub.waitForTimeout(1000);
    await expect(pub.locator(".rs-fb-foot")).toHaveCount(0);
  }
  expect(log.errors).toEqual([]);
});

// iPhone sizes, with the notch and home bar: the photo used to be left with no height at all.
for (const [phone, width, height, top, bottom] of [["SE", 375, 667, 20, 0], ["13 mini", 375, 812, 50, 34], ["15", 393, 852, 59, 34], ["16 Pro Max", 440, 956, 62, 34]]) {
  test(`a friend's album on an iPhone ${phone}: a large photo`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone" || !fs.readFileSync(path.join(COPY, "site/js/album-page.js"), "utf8").includes("framed"), "phone only, and the friend's copy needs the fix");
    await page.setViewportSize({ width, height });
    await (await page.context().newCDPSession(page)).send("Emulation.setSafeAreaInsetsOverride", { insets: { top, bottom, left: 0, right: 0 } });
    const f = await openFriend(page);
    await expect(f.locator("#ride-name")).toHaveText("Sam's Loop");
    await page.locator('.fm-seg [data-k="album"]').click();
    await expect(f.locator("#count")).toHaveText("3 / 3");
    await expect.poll(async () => (await f.locator("#stage img").boundingBox())?.width || 0).toBeGreaterThan(width * 0.85);
    // All of it, its buttons and the drag bar inside the frame; nothing on top of each other.
    const [img, nav, split, frame] = await Promise.all([f.locator("#stage img"), f.locator(".nav"), f.locator("#asplit"), page.locator(".fm-view iframe")].map((l) => l.boundingBox()));
    expect(img.y + img.height).toBeLessThanOrEqual(nav.y + 1);
    expect(nav.y + nav.height).toBeLessThanOrEqual(split.y + 1);
    expect(split.y + split.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
  });
}
