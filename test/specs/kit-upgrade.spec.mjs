// Kit only, run by test/upgrade.sh: a rider's copy on the last release updates
// itself to the next one with one tap. The pages, the "Get Ride Studio updates"
// job's own steps, update-worker.sh and the Worker are the real ones; only
// GitHub, Cloudflare and the outside services are pretend.
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { execFile, execFileSync } from "node:child_process";
import { test, expect, REPO, SITE, MOCK, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

const { UPGRADE_TO: TO, UPGRADE_TMP: TMP } = process.env;
test.skip(!TO, "run it with test/upgrade.sh");
test.describe.configure({ timeout: 150_000 });
test.use({ who: "rider", hour: 15 });

const CORS = { "Access-Control-Allow-Origin": "*" };
const read = (dir, f) => fs.readFileSync(path.join(dir, f), "utf8");
const run = (cmd, args, env) => new Promise((done) => execFile(cmd, args, { cwd: REPO, env: { PATH: process.env.PATH, HOME: TMP, GIT_CONFIG_NOSYSTEM: "1", ...env } }, (err, out, errOut) => done({ ok: !err, out: out + errOut })));

// The "run: |" steps of the copy's own update.yml, with curl answering from the new release.
async function websiteJob() {
  const lines = read(REPO, ".github/workflows/update.yml").split("\n"), steps = [];
  for (let i = 0; i < lines.length; i++) if (/^\s+run: \|$/.test(lines[i])) {
    const pad = lines[i].search(/\S/), body = [];
    while (++i < lines.length && (!lines[i].trim() || lines[i].search(/\S/) > pad)) body.push(lines[i].slice(pad + 2));
    steps.push(body.join("\n"));
  }
  expect(steps).toHaveLength(2);
  const bin = path.join(TMP, "bin"), envFile = path.join(TMP, "env"), sum = path.join(TMP, "summary");
  fs.writeFileSync(path.join(bin, "curl"), `#!/bin/bash\nout=; url=; while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift;; http*) url=$1;; esac; shift; done\ncase "$url" in *codeload.github.com/ProfB-1111/ride-studio/tar.gz/refs/heads/release) cp "${TMP}/kit.tgz" "$out";; *) exit 0;; esac\n`, { mode: 0o755 });
  fs.writeFileSync(envFile, ""); fs.writeFileSync(sum, "");
  const env = { PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: path.join(TMP, "run"), GITHUB_ENV: envFile, GITHUB_STEP_SUMMARY: sum, KIT: "ProfB-1111/ride-studio", CHANNEL: "release" };
  fs.mkdirSync(env.RUNNER_TEMP, { recursive: true });
  for (const s of steps) {
    for (const l of fs.readFileSync(envFile, "utf8").split("\n").filter(Boolean)) env[l.slice(0, l.indexOf("="))] = l.slice(l.indexOf("=") + 1);
    const r = await run("bash", ["-e", "-o", "pipefail", "-c", s.replace(/\$\{\{[^}]*\}\}/g, "x")], env);
    expect(r.ok, r.out).toBe(true);
  }
  return fs.readFileSync(sum, "utf8");
}

// Cloudflare: the Worker's code, bindings and schedule. What's put there runs in the mock Worker.
async function cloudflare(code) {
  const c = { code, live: "v1", bindings: [{ type: "kv_namespace", name: "RIDES", namespace_id: "kv" }, { type: "secret_text", name: "ADMIN_PASSWORD" }, { type: "secret_text", name: "GITHUB_TOKEN" }] };
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const x of req) chunks.push(x);
    const p = req.url.split("?")[0], send = (r, s = 200) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(r)); };
    if (p.startsWith("/site")) { const r = await fetch(MOCK + req.url.slice(5)); res.writeHead(r.status, { "Content-Type": "application/json" }); return res.end(await r.text()); }
    const q = p.replace("/accounts/acc/workers/scripts/ride-studio", "");
    if (q === "/content/v2") { const f = new FormData(); f.set("worker.js", new File([c.code], "worker.js", { type: "application/javascript+module" })); const r = new Response(f); res.writeHead(200, { "Content-Type": r.headers.get("content-type"), "cf-entrypoint": "worker.js" }); return res.end(Buffer.from(await r.arrayBuffer())); }
    if (q === "/content") { const f = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": req.headers["content-type"] } }).formData(); c.code = await f.get(JSON.parse(await f.get("metadata").text()).main_module).text(); c.live = "v2"; await c.deploy(c.code); return send({ success: true, result: {} }); }
    if (q === "/settings") return send({ result: { bindings: c.bindings, compatibility_date: "2026-01-01" } });
    if (q === "/schedules") return send({ result: { schedules: [{ cron: "0 * * * *" }] } });
    if (q === "/deployments") return send({ result: { deployments: [{ versions: [{ version_id: c.live, percentage: 100 }] }] } });
    send({ errors: [{ message: "unknown" }] }, 404);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  c.base = `http://127.0.0.1:${server.address().port}`;
  c.close = () => server.close();
  return c;
}

test("from the last release to the next one: one tap, nothing lost", async ({ page, log }, info) => {
  const was = JSON.parse(read(REPO, "site/version.json")), next = JSON.parse(read(TO, "site/version.json"));
  const settings = read(REPO, "site/settings.js"), workflow = read(REPO, ".github/workflows/update-worker.yml");
  const oldWorker = read(REPO, "worker/worker.js"), newWorker = read(TO, "worker/worker.js");
  const git = (...a) => execFileSync("git", ["-C", REPO, ...a], { encoding: "utf8" });

  // The mock Worker runs worker.js from a folder of its own: Cloudflare's code, not the copy's.
  const livePath = path.join(process.env.WORKER_REPO, "worker/worker.js");
  const deploy = async (code) => { fs.writeFileSync(livePath, code); await mock.deploy(); };
  const cloud = await cloudflare(oldWorker);
  cloud.deploy = deploy;
  await deploy(oldWorker);
  await mock.reset({ GITHUB_TOKEN: "good" });
  const ride = await seedRide({ kind: "live" });
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { dayPlan: { dist: [60000, 80000], climb: null, rest: 1, weekStart: null } });
  await mock.admin("POST", "/admin/update-worker", { what: "check", repo: "t/t" });
  for (let i = 0; i < 3; i++) await mock.admin("GET", "/admin/update-worker?repo=t/t");
  expect((await mock.get("/config")).workerVersion).toBe(was.worker);
  const before = await mock.kv();

  // The rider's phone has the old version saved.
  await page.goto(SITE + "studio.html");
  await expect(page.locator("#ride-name")).toHaveText("Green Mountain Loop");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.locator("#studio-ver")).toContainText(was.version);

  // GitHub: the website job, then the Worker's.
  const did = [];
  let web = null;
  await page.route(/raw\.githubusercontent\.com\/.*\/site\/(version|changes)\.json/, (r) => { const f = path.join(TO, "site", path.basename(r.request().url())); return fs.existsSync(f) ? r.fulfill({ json: JSON.parse(fs.readFileSync(f)), headers: CORS }) : r.fulfill({ status: 404, headers: CORS }); });
  await page.route(/\/admin\/update(\?|$)/, async (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: web || { status: "none" }, headers: CORS });
    const summary = await websiteJob();
    did.push("website");
    expect(summary).toContain(`Updated to version ${next.version} (was ${was.version})`);
    web = { status: "completed", conclusion: "success", created: await page.evaluate(() => new Date().toISOString()), url: "https://github.com/t/t" };
    return r.fulfill({ json: { ok: true }, headers: CORS });
  });
  await page.route(/\/admin\/update-worker/, async (r) => {
    if (r.request().method() === "POST") {
      const { what } = r.request().postDataJSON();
      did.push(`worker ${what}`);
      const out = await run("bash", ["scripts/update-worker.sh", what === "undo" ? "Undo the last update" : "Update the Worker"], { CLOUDFLARE_API_BASE: cloud.base, WORKER_NAME: "ride-studio", CLOUDFLARE_API_TOKEN: "good-key", CLOUDFLARE_ACCOUNT_ID: "acc", UPDATE_WORKER_PAUSE_MS: "5" });
      expect(out.ok, out.out).toBe(true);
    }
    return r.fallback();
  });

  await page.goto(SITE + "admin.html");
  const note = page.locator("#update-note");
  await expect(note).toContainText(`Update available: version ${next.version}`);
  await expect(note.locator("li")).toHaveText([...next.notes, ...(next.worker > was.worker ? next.workerNotes : [])]);
  await note.screenshot({ path: info.outputPath("update-card.png") });
  await page.locator("#btn-update").click();
  await expect(page.locator("#update-msg")).toContainText("✓ Updated.", { timeout: 90000 });
  expect(did).toEqual(["website", ...(next.worker > was.worker ? ["worker update"] : [])]);

  // The copy: the new release, with the rider's own settings and workflows as they were.
  expect(read(REPO, "site/settings.js")).toBe(settings);
  expect(read(REPO, ".github/workflows/update-worker.yml")).toBe(workflow);
  const differ = execFileSync("bash", ["-c", 'git -C "$1" archive HEAD | (mkdir -p "$2/new" && tar -x -C "$2/new"); diff -rq "$2/new" "$3" -x .git -x .github || true', "x", TO, TMP, REPO], { encoding: "utf8" });
  expect(differ.trim().split("\n").filter(Boolean)).toHaveLength(1);
  expect(differ).toContain("settings.js");
  expect(git("ls-remote", "--heads", "origin")).toMatch(/before-update-/);
  // The Worker: the new code, on the same storage.
  if (next.worker > was.worker) {
    expect(cloud.code).toBe(newWorker);
    expect(git("ls-remote", "--heads", "origin")).toContain("worker-before-update");
  }
  expect((await mock.get("/config")).workerVersion).toBe(next.worker);
  const after = await mock.kv();
  for (const k of Object.keys(before).filter((k) => /^ride/.test(k))) expect(after[k], k).toEqual(before[k]);

  await page.locator("#btn-reload").click();
  await expect(page.locator("#wu-state")).toHaveText("✅ Up to date");
  await expect(note).toBeHidden();
  await expect(page.locator("#kit-version")).toContainText(next.version);
  await page.locator("#worker-update").screenshot({ path: info.outputPath("up-to-date.png") });

  // Studio on the phone moves to the new version too, with the ride and its plan.
  await page.goto(SITE + "studio.html");
  await expect(page.locator("#ride-name")).toHaveText("Green Mountain Loop");
  await expect(async () => { await page.reload(); await expect(page.locator("#studio-ver")).toContainText(next.version, { timeout: 2000 }); }).toPass({ timeout: 40000 });
  // (Not here: the app's own new sw-app.js. Chromium checks for it outside Playwright's fake site.)
  await page.screenshot({ path: info.outputPath("studio.png"), fullPage: true });
  await page.goto(`${SITE}admin.html#ride=${ride.id}`);
  await expect(page.locator("#nr-d1")).toHaveValue("50");
  expect(log.errors).toEqual([]);
  cloud.close();
});
