// The "Update Worker" button's script against a pretend Cloudflare: only the
// code changes, and a bad update puts the old version back by itself.
import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../scripts/update-worker.mjs", import.meta.url));
const WORKER = fileURLToPath(new URL("../../worker/worker.js", import.meta.url));

test.skip(({ isMobile }) => isMobile, "No page involved: once is enough");

// Versions hold code + bindings, like Cloudflare's; the schedule sits beside them.
async function pretendCloudflare(faults = {}) {
  const bindings = () => [
    { type: "kv_namespace", name: "RIDES", namespace_id: "kv-1" },
    { type: "secret_text", name: "ADMIN_PASSWORD" },
    { type: "plain_text", name: "RWGPS_CLIENT_ID", text: "private-ish-value" },
  ];
  const s = { versions: { v1: { code: "old code", bindings: bindings() } }, live: "v1", crons: ["0 * * * *"], calls: [], broken: false };
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const path = req.url.split("?")[0];
    const send = (result, status = 200) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(result)); };
    if (path.startsWith("/site/")) {
      if (s.broken && s.live !== "v1") return send({ error: "boom" }, 500);
      if (path === "/site/rides") return send([{ id: "r1" }]);
      return send({ id: "r1" });
    }
    s.calls.push(`${req.method} ${path}`);
    if (req.headers.authorization !== "Bearer good-key") return send({ success: false, errors: [{ code: 10000, message: "Authentication error" }] }, 403);
    const p = path.replace("/accounts/acc/workers/scripts/my-worker", "");
    const v = s.versions[s.live];
    if (p === "/content/v2") {
      const form = new FormData();
      form.set("worker.js", new File([v.code], "worker.js", { type: "application/javascript+module" }));
      const r = new Response(form);
      res.writeHead(200, { "Content-Type": r.headers.get("content-type"), "cf-entrypoint": "worker.js" });
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (p === "/content" && req.method === "PUT") {
      if (faults.refuse) return send({ success: false, errors: [{ code: 10021, message: "Script startup error" }] }, 400);
      const form = await new Response(body, { headers: { "Content-Type": req.headers["content-type"] } }).formData();
      const meta = JSON.parse(await form.get("metadata").text());
      expect(meta).toEqual({ main_module: "worker.js" });
      s.versions.v2 = { code: await form.get(meta.main_module).text(), bindings: bindings().filter((b) => !(faults.dropText && b.type === "plain_text")) };
      s.live = "v2";
      if (faults.dropCron) s.crons = [];
      s.broken = !!faults.crash;
      return send({ success: true, result: {} });
    }
    if (p === "/settings") return send({ result: { bindings: v.bindings, compatibility_date: "2026-01-01" } });
    if (p === "/schedules") {
      if (req.method === "PUT") s.crons = JSON.parse(body).map((c) => c.cron);
      return send({ result: { schedules: s.crons.map((cron) => ({ cron, modified_on: String(Math.random()) })) } });
    }
    if (p === "/deployments") {
      if (req.method === "POST") s.live = JSON.parse(body).versions[0].version_id;
      return send({ result: { deployments: [{ versions: [{ version_id: s.live, percentage: 100 }] }] } });
    }
    send({ errors: [{ code: 1, message: "unknown" }] }, 404);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  s.run = (cmd, file = WORKER, more = {}) => new Promise((done) => execFile(process.execPath, [SCRIPT, cmd, file], {
    env: { PATH: process.env.PATH, CLOUDFLARE_API_BASE: base, WORKER_URL: `${base}/site`, WORKER_NAME: "my-worker", CLOUDFLARE_API_TOKEN: " good-key\n", CLOUDFLARE_ACCOUNT_ID: "acc", UPDATE_WORKER_PAUSE_MS: "5", ...more },
  }, (err, out, errOut) => done({ ok: !err, out: out + errOut })));
  s.base = base;
  s.close = () => server.close();
  return s;
}

let cloud;
test.afterEach(() => cloud?.close());
const wrote = () => cloud.calls.filter((c) => !c.startsWith("GET"));

test("puts the new code in and leaves everything else", async () => {
  cloud = await pretendCloudflare();
  const r = await cloud.run("put");
  expect(r.out).toContain("The Worker is updated");
  expect(r.ok).toBe(true);
  expect(cloud.versions[cloud.live].code).toBe(await readFile(WORKER, "utf8"));
  expect(wrote()).toEqual(["PUT /accounts/acc/workers/scripts/my-worker/content"]);
  expect(r.out).not.toContain("private-ish-value");
});

test("check and save change nothing", async () => {
  cloud = await pretendCloudflare();
  const r = await cloud.run("check");
  expect(r.ok).toBe(true);
  expect(r.out).toContain("RWGPS_CLIENT_ID");
  expect(r.out).not.toContain("private-ish-value");
  const file = join(await mkdtemp(join(tmpdir(), "uw-")), "live.js");
  expect((await cloud.run("save", file)).ok).toBe(true);
  expect(await readFile(file, "utf8")).toBe("old code");
  expect(wrote()).toEqual([]);
});

for (const [name, faults, says] of [
  ["a lost setting", { dropText: true }, "RWGPS_CLIENT_ID (missing)"],
  ["a lost schedule", { dropCron: true }, "schedule"],
  ["code that crashes", { crash: true }, "the ride list (500)"],
]) {
  test(`${name}: the old version goes back`, async () => {
    cloud = await pretendCloudflare(faults);
    const r = await cloud.run("put");
    expect(r.ok).toBe(false);
    expect(r.out).toContain(says);
    expect(r.out).toContain("The old version is back and working");
    expect(cloud.live).toBe("v1");
    expect(cloud.crons).toEqual(["0 * * * *"]);
  });
}

test("code Cloudflare refuses, a bad key, no key, half a file: nothing changes", async () => {
  cloud = await pretendCloudflare({ refuse: true });
  let r = await cloud.run("put");
  expect(r.ok).toBe(false);
  expect(r.out).toContain("Nothing was changed");
  r = await cloud.run("put", WORKER, { CLOUDFLARE_API_TOKEN: "old-key" });
  expect(r.out).toContain("didn't accept the key");
  expect(r.out).not.toContain("old-key");
  r = await cloud.run("put", WORKER, { CLOUDFLARE_API_TOKEN: "" });
  expect(r.out).toContain("CLOUDFLARE_API_TOKEN isn't saved in GitHub yet");
  const half = join(await mkdtemp(join(tmpdir(), "uw-")), "half.js");
  await writeFile(half, "export default {}");
  r = await cloud.run("put", half);
  expect(r.out).toContain("doesn't look like a whole Worker");
  expect(cloud.live).toBe("v1");
});

// The kit keeps the workflow's steps in a script, so a Web Update can change them.
test("kit: update, undo and check, in a copy of the repo", async () => {
  const KIT_REPO = process.env.RS_REPO;
  test.skip(!KIT_REPO || !existsSync(join(KIT_REPO, "scripts/update-worker.sh")), "kit only");
  const cloud = await pretendCloudflare();
  const dir = await mkdtemp(join(tmpdir(), "kit-copy-"));
  const git = (...a) => execFileSync("git", ["-C", join(dir, "copy"), ...a], { encoding: "utf8" });
  execFileSync("git", ["init", "-q", "--bare", join(dir, "origin")]);
  for (const f of ["scripts", "worker", "site"]) await mkdir(join(dir, "copy", f), { recursive: true });
  for (const f of ["scripts/update-worker.sh", "scripts/update-worker.mjs", "worker/worker.js"]) await copyFile(join(KIT_REPO, f), join(dir, "copy", f));
  await writeFile(join(dir, "copy/site/settings.js"), `window.S = {\n  workerUrl: "${cloud.base}/site",\n};\n`);
  git("init", "-q", "-b", "main"); git("remote", "add", "origin", join(dir, "origin"));
  const run = (what, more = {}) => new Promise((done) => execFile("bash", ["scripts/update-worker.sh", what], {
    cwd: join(dir, "copy"),
    env: { PATH: process.env.PATH, HOME: dir, CLOUDFLARE_API_BASE: cloud.base, WORKER_NAME: "my-worker", CLOUDFLARE_API_TOKEN: "good-key", CLOUDFLARE_ACCOUNT_ID: "acc", UPDATE_WORKER_PAUSE_MS: "5", ...more },
  }, (err, out, errOut) => done({ ok: !err, out: out + errOut })));
  const live = () => cloud.versions[cloud.live].code;
  const fresh = await readFile(join(KIT_REPO, "worker/worker.js"), "utf8");
  const older = cloud.versions.v1.code = `// an older version\n${fresh}`;

  expect(await run("Undo the last update")).toMatchObject({ ok: false, out: expect.stringContaining("no earlier update") });
  expect(await run("Only check, change nothing")).toMatchObject({ ok: true });
  expect(live()).toBe(older);
  expect(await run("Update the Worker", { CLOUDFLARE_API_TOKEN: "bad" })).toMatchObject({ ok: false });
  expect(live()).toBe(older);
  expect(await run("Update the Worker", { WORKER_NAME: "" })).toMatchObject({ ok: false, out: expect.stringContaining("WORKER_NAME") });
  expect(await run("Update the Worker")).toMatchObject({ ok: true });
  expect(live()).toBe(fresh);
  expect(await run("Update the Worker")).toMatchObject({ ok: true }); // again: Undo still has the older code
  const undo = await run("Undo the last update");
  expect(undo.out).toContain("✅");
  expect(live()).toBe(older);
  cloud.close();
  await rm(dir, { recursive: true });
});
