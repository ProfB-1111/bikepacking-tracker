// Kit only: "Set up Ride Studio" (setup guide, step 5) against a pretend
// Cloudflare and GitHub, with a key that may only edit one Worker, and the
// guide's steps 4 and 5 that lead to it.
import { createServer } from "node:http";
import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, expectClean, KIT, SITE } from "../lib/site.mjs";
import { NORMAL_FAILS } from "../lib/expected.mjs";

const REPO = process.env.RS_REPO || "";
test.skip(!KIT || !existsSync(join(REPO, "scripts/set-up.mjs")), "kit only");
const KV = "0123456789abcdef0123456789abcdef";
const GKEY = "AIzaPretendKey_0123456789abcdefghijkl";
const HELLO = 'export default { async fetch() { return new Response("Hello World!"); } };';

async function pretend(start = {}) {
  const s = { code: HELLO, bindings: [], crons: [], on: true, puts: 0, builds: 0, started: [], refused: [], pages: true, kv: KV, date: "2026-12-01", ...start };
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks), path = req.url.split("?")[0], auth = req.headers.authorization || "";
    const send = (r, status = 200) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(status === 204 ? undefined : JSON.stringify(r)); };
    const has = (n) => s.bindings.find((b) => b.name === n);
    if (path.startsWith("/repos/")) {
      if (path.endsWith("/pages/builds")) { if (!s.pages) return send({}, 404); s.builds++; return send({}, 201); }
      if (path.endsWith("/update-worker.yml/dispatches")) { if (auth !== "Bearer gh-good") return send({}, 403); s.started.push(JSON.parse(body)); return send(null, 204); }
      return send({}, 404);
    }
    if (path === "/config") return /Ride Studio/.test(s.code) ? send({ storage: !!has("RIDES"), adminPassword: !!has("ADMIN_PASSWORD") }) : send("Hello World!");
    if (path === "/admin/check") return send({}, auth === `Bearer ${has("ADMIN_PASSWORD")?.text}` ? 200 : 401);
    if (auth !== "Bearer cf-good") return send({ errors: [{ code: 10000, message: "Authentication error" }] }, 403);
    const p = path.replace("/accounts/acc/workers/scripts/ride-studio", "");
    if (p === path) { s.refused.push(path); return send({ errors: [{ code: 10000, message: "Authentication error" }] }, 403); } // outside its one Worker
    if (p === "/content/v2") return res.end(s.code);
    if (p === "/settings") return send({ result: { compatibility_date: s.date, bindings: s.bindings.map((b) => (b.type === "secret_text" ? { type: b.type, name: b.name } : b)) } });
    if (p === "/schedules") { if (req.method === "PUT") s.crons = JSON.parse(body).map((c) => c.cron); return send({ result: { schedules: s.crons.map((cron) => ({ cron })) } }); }
    if (p === "/subdomain") { if (req.method === "POST") s.on = JSON.parse(body).enabled; return send({ result: { enabled: s.on } }); }
    if (p === "" && req.method === "PUT") {
      const form = await new Response(body, { headers: { "Content-Type": req.headers["content-type"] } }).formData();
      const meta = JSON.parse(await form.get("metadata").text());
      if (meta.bindings.some((b) => b.type === "kv_namespace" && b.namespace_id !== s.kv)) return send({ errors: [{ code: 10041, message: "KV namespace not found" }] }, 400);
      s.bindings = meta.bindings.map((b) => (b.type === "inherit" ? has(b.name) : b));
      s.code = await form.get(meta.main_module).text(); s.date = meta.compatibility_date || "2021-11-02"; s.puts++;
      return send({ result: {} });
    }
    send({ errors: [] }, 404);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = await mkdtemp(join(tmpdir(), "set-up-")), copy = join(dir, "copy");
  const git = (...a) => execFileSync("git", ["-C", copy, ...a], { encoding: "utf8" });
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(dir, "origin")]);
  for (const f of ["scripts", "worker", "site"]) await mkdir(join(copy, f), { recursive: true });
  for (const f of ["scripts/set-up.mjs", "worker/worker.js", "site/settings.js"]) await copyFile(join(REPO, f), join(copy, f));
  git("init", "-q", "-b", "main"); git("remote", "add", "origin", join(dir, "origin"));
  git("add", "."); git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "copy");
  // The rider's address is https://….workers.dev: send it to the pretend one.
  const hook = join(dir, "hook.mjs");
  await writeFile(hook, `const f = globalThis.fetch; globalThis.fetch = (u, o) => f(String(u).replace("https://ride-studio.tester.workers.dev", "${base}"), o);`);
  s.settings = { worker: "https://ride-studio.tester.workers.dev", name: "ride-studio", storage: KV, device: "garmin", mapshare: "TestRider", map: "free", googlekey: GKEY };
  s.run = (more = {}, settings = {}) => new Promise((done) => execFile(process.execPath, ["--import", hook, "scripts/set-up.mjs"], {
    cwd: copy,
    env: { PATH: process.env.PATH, HOME: dir, CLOUDFLARE_API_BASE: base, GITHUB_API_URL: base, GITHUB_REPOSITORY: "testrider/ride-studio", GITHUB_TOKEN: "job", SET_UP_PAUSE_MS: "2",
      CLOUDFLARE_API_TOKEN: " cf-good\n", CLOUDFLARE_ACCOUNT_ID: "acc", RIDE_STUDIO_TOKEN: "gh-good", ADMIN_PASSWORD: "my-secret-pw",
      RIDE_STUDIO_SETTINGS: Object.entries({ ...s.settings, ...settings }).map(([k, v]) => `${k} = ${v}`).join("\r\n"), ...more },
  }, (err, out, errOut) => done({ ok: !err, out: out + errOut })));
  s.value = (n) => s.bindings.find((b) => b.name === n)?.text;
  s.published = () => execFileSync("git", ["-C", join(dir, "origin"), "show", "main:site/settings.js"], { encoding: "utf8" });
  s.close = () => server.close();
  return s;
}

test.describe("the GitHub job", () => {
  test.skip(({ isMobile }) => isMobile, "no page: once is enough");
  let c;
  test.afterEach(() => c?.close());

  test("from an empty Worker to a running Ride Studio", async () => {
    c = await pretend({ on: false });
    const r = await c.run();
    expect(r.out).toContain("**Done.**");
    expect(r.ok).toBe(true);
    expect(c.code).toBe(await readFile(join(REPO, "worker/worker.js"), "utf8"));
    expect(c.bindings.find((b) => b.name === "RIDES")).toEqual({ type: "kv_namespace", name: "RIDES", namespace_id: KV });
    expect(c.bindings.map((b) => b.name).sort()).toEqual(["ADMIN_PASSWORD", "GITHUB_TOKEN", "GOOGLE_DRIVE_KEY", "MAPSHARE_ID", "RIDES"]);
    expect(c.bindings.filter((b) => b.type === "secret_text").map((b) => b.name).sort()).toEqual(["ADMIN_PASSWORD", "GITHUB_TOKEN"]);
    expect([c.value("MAPSHARE_ID"), c.on, c.crons, c.date, c.builds]).toEqual(["TestRider", true, [], "2026-12-01", 1]);
    expect(c.refused).toEqual([]); // nothing beyond the one-Worker key
    expect(c.published()).toContain('workerUrl: "https://ride-studio.tester.workers.dev"');
    expect(c.published()).toContain('mapshareId: "TestRider"');
    expect(c.started).toEqual([{ ref: "main", inputs: { what: "Only check, change nothing" } }]);
    for (const secret of ["my-secret-pw", "gh-good", "cf-good", GKEY, KV, "TestRider"]) expect(r.out).not.toContain(secret); // public logs
  });

  test("SPOT, Google Maps; then again without the passwords", async () => {
    c = await pretend();
    const spot = "0abcDEF1234567890abcdefGHIJKLMNO1";
    expect((await c.run({}, { device: "spot", spot, mapshare: "", map: "google" })).ok).toBe(true);
    expect([c.value("SPOT_FEED_ID"), c.value("GOOGLE_MAPS_KEY"), c.value("MAPSHARE_ID"), c.crons]).toEqual([spot, GKEY, undefined, ["13 * * * *"]]);
    expect(c.published()).toContain('mapshareId: ""');
    c.bindings.push({ type: "secret_text", name: "GARMIN_CONNECT_KEY", text: "keep" });
    const r = await c.run({ ADMIN_PASSWORD: "", RIDE_STUDIO_TOKEN: "" });
    expect(r.ok).toBe(true);
    expect(r.out).toContain("One-tap updates are off");
    expect([c.value("GARMIN_CONNECT_KEY"), c.value("ADMIN_PASSWORD"), c.value("MAPSHARE_ID"), c.value("SPOT_FEED_ID")]).toEqual(["keep", "my-secret-pw", "TestRider", undefined]);
  });

  for (const [name, start, env, settings, says] of [
    ["no Cloudflare key", {}, { CLOUDFLARE_API_TOKEN: "" }, {}, "CLOUDFLARE_API_TOKEN isn't saved"],
    ["a wrong key", {}, { CLOUDFLARE_API_TOKEN: "nope" }, {}, "didn't accept the key"],
    ["no password", {}, { ADMIN_PASSWORD: "" }, {}, "ADMIN_PASSWORD isn't saved"],
    ["no settings", {}, { RIDE_STUDIO_SETTINGS: "" }, {}, "RIDE_STUDIO_SETTINGS isn't saved"],
    ["half a storage ID", {}, {}, { storage: "0123" }, "32 letters and numbers"],
    ["another storage's ID", {}, {}, { storage: "f".repeat(32) }, "doesn't know that storage"],
    ["an address with code in it", {}, {}, { mapshare: 'x"};alert(1)//' }, "MapShare name is missing or looks wrong"],
    ["a Worker that does something else", { code: "export default { shop: 1 }" }, {}, {}, "already has other code"],
    ["Evan's own tracker's Worker", { code: "/**\n * bikepacking-feed — Cloudflare Worker\n */\n// shown in this Ride Studio's Map" }, {}, {}, "already has other code"],
    ["a Worker with rides in another storage", { bindings: [{ type: "kv_namespace", name: "RIDES", namespace_id: "a".repeat(32) }] }, {}, {}, "different storage"],
  ]) test(`${name}: says so, changes nothing`, async () => {
    c = await pretend(start);
    const before = c.code;
    const r = await c.run(env, settings);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("❌");
    expect(r.out).toContain(says);
    expect([c.puts, c.code, c.builds]).toEqual([0, before, 0]);
  });

  test("website not turned on; a token that can't start jobs", async () => {
    c = await pretend({ pages: false });
    let r = await c.run();
    expect(r.ok).toBe(false);
    expect(r.out).toContain("your website isn't turned on yet");
    c.pages = true;
    r = await c.run({ RIDE_STUDIO_TOKEN: "gh-bad" });
    expect(r.ok).toBe(true);
    expect(r.out).toContain("one-tap updates aren't");
  });
});

test.describe("the guide", () => {
  const type = async (page, id, value) => { await page.locator(`#${id}`).fill(value); await page.locator(`#${id}`).dispatchEvent("input"); };
  const noSideScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  test("steps 2 to 5: the settings text, and only when it's complete", async ({ page, log, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.route("https://ride-studio.tester.workers.dev/**", (r) => r.fulfill({ body: "Hello World!" }));
    await page.goto(`${SITE}guide/connect.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.locator("#ride-missing")).toContainText("your MapShare name");
    await expect(page.locator("#copy-settings")).toBeDisabled();
    await page.goto(`${SITE}guide/device.html`);
    await type(page, "mapshare", "share.garmin.com/TestRider");
    await page.goto(`${SITE}guide/worker.html`);
    await type(page, "worker", "ride-studio.tester.workers.dev/");
    await type(page, "kv", KV.slice(3));
    await page.locator("#check-s4").click();
    await expect(page.locator("#checks-s4 > li").nth(1)).toContainText("has 29 characters");
    await expect(page.locator("#done-s4")).toBeHidden();
    // An address in Cloudflare holds the account's ID too: only the storage's own counts.
    const account = "f".repeat(32);
    await type(page, "kv", `https://dash.cloudflare.com/${account}/workers/kv/namespaces`);
    await page.locator("#check-s4").click();
    await expect(page.locator("#checks-s4 > li").nth(1)).toContainText("not the storage's ID");
    await expect(page.locator("#done-s4")).toBeHidden();
    await type(page, "kv", ` ${KV} `);
    await page.locator("#check-s4").click();
    await expect(page.locator("#done-s4")).toBeVisible();
    await type(page, "kv", `https://dash.cloudflare.com/${account}/workers/kv/namespaces/${KV}/kv-pairs?x=1`);
    await page.locator("#check-s4").click();
    await expect(page.locator("#done-s4")).toBeVisible();
    await noSideScroll(page);
    await page.screenshot({ path: test.info().outputPath("step4.png"), fullPage: true });
    await page.locator("#done-s4 a").click();
    await expect(page.locator("#ride-missing")).toBeHidden();
    await page.locator("#copy-settings").click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(
      `worker = https://ride-studio.tester.workers.dev\nname = ride-studio\nstorage = ${KV}\ndevice = garmin\nmapshare = TestRider\nmap = free\ngooglekey =`);
    await noSideScroll(page);
    await page.screenshot({ path: test.info().outputPath("step5.png"), fullPage: true });
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("step 5: make the key, then save it: the Secret box comes before the Name", async ({ page }) => {
    await page.goto(`${SITE}guide/connect.html`);
    const names = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "RIDE_STUDIO_TOKEN", "ADMIN_PASSWORD", "RIDE_STUDIO_SETTINGS"];
    for (const [i, name] of names.entries()) {
      const box = page.locator(".save").filter({ hasText: `Secret ${i + 1} of 5` });
      await expect(box).toHaveCount(1);
      await expect(box.locator(`button[data-copy="${name}"]`)).toHaveCount(1);
      await expect(page.locator(`button[data-copy="${name}"]`)).toHaveCount(1);
      const text = await box.innerText();
      expect(text).toContain("scroll to the bottom");
      expect(text.indexOf("Secret box")).toBeGreaterThan(0);
      expect(text.indexOf("Secret box")).toBeLessThan(text.indexOf(name));
      await expect(box.locator("a[data-gh]")).toHaveAttribute("href", "https://github.com/testrider/ride-studio/settings/secrets/actions/new");
    }
    expect((await page.locator("#secret-names + p + ul code").allInnerTexts()).sort()).toEqual([...names].sort());
    await expect(page.locator('a[data-gh^="actions"]')).toHaveAttribute("href", "https://github.com/testrider/ride-studio/actions/workflows/set-up.yml");
    await noSideScroll(page);
    await page.screenshot({ path: `/tmp/step5-${test.info().project.name}.png`, fullPage: true });
  });

  test("updates by one tap or by hand: shown side by side, one picked", async ({ page }) => {
    await page.goto(`${SITE}guide/connect.html`);
    await expect(page.locator("main")).toContainText("One-tap updates are included.");
    const group = page.locator(".g-group").filter({ has: page.locator('a[href^="one-tap.html"]') });
    await expect(group.locator("h2")).toHaveText("Recommended");
    await page.goto(`${SITE}guide/index.html`);
    await expect(page.locator('#recommended + ul a[href="one-tap.html"]')).toBeVisible();
    await page.goto(`${SITE}guide/by-hand.html`);
    await expect(page.locator('#then-one-tap + p a[href="one-tap.html"]').last()).toBeVisible();
    await page.goto(`${SITE}guide/one-tap.html`);
    await expect(page.locator("#upd-tap")).toBeChecked();
    await expect(page.locator("#part-a")).toBeVisible();
    await expect(page.locator(".up-hand")).toBeHidden();
    await noSideScroll(page);
    await page.screenshot({ path: `/tmp/upd-tap-${test.info().project.name}.png`, fullPage: true });
    await page.locator(".opt", { has: page.locator("#upd-hand") }).locator("li").first().click(); // anywhere on the card
    await expect(page.locator("#upd-hand")).toBeChecked();
    await expect(page.locator("#part-a")).toBeHidden();
    await expect(page.locator(".up-hand a[data-gh]").first()).toHaveAttribute("href", "https://github.com/testrider/ride-studio/actions/workflows/update.yml");
    await expect(page.locator(".up-hand a[data-gh]").last()).toHaveAttribute("href", "https://github.com/testrider/ride-studio/blob/main/worker/worker.js");
    await noSideScroll(page);
    await page.screenshot({ path: `/tmp/upd-hand-${test.info().project.name}.png`, fullPage: true });
    // Base Camp's "Finish the update" and links to one part always show the one-tap steps.
    await page.evaluate(() => { location.hash = "update"; });
    await expect(page.locator("#upd-tap")).toBeChecked();
    await expect(page.locator("#update")).toHaveAttribute("open", "");
    await expect(page.locator("#part-a")).toBeVisible();
  });

  test("by hand still has everything", async ({ page }) => {
    await page.goto(`${SITE}guide/by-hand.html`);
    for (const id of ["copy-worker", "secret-pic", "settings-out", "edit-link", "worker"]) await expect(page.locator(`#${id}`)).toHaveCount(1);
    await noSideScroll(page);
    await page.screenshot({ path: test.info().outputPath("by-hand.png"), fullPage: true });
  });
});
