// The Change log page (from Update in Base Camp): every version, newest first,
// split into Web update and Worker update, fed by version.json and changes.json.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { test, expect, SITE, REPO, mock } from "../lib/site.mjs";

test.skip(!fs.existsSync(path.join(REPO, "site/changes.json")), "this copy has no change log yet");
const read = (f) => JSON.parse(fs.readFileSync(path.join(REPO, f), "utf8"));
const CORS = { "Access-Control-Allow-Origin": "*" };
const old = () => read("site/changes.json");
// The release after the newest in the list: web only, or with a Worker update.
const after = (worker) => { const [a, w, l] = old()[0].version.split(".").map(Number); return [a, w + worker, l + 1].join("."); };
const next = (more) => ({ version: after(0), date: "2027-01-02", worker: 4, notes: ["Brand new.", old()[0].notes[0]], workerNotes: ["Reworded."], ...more });
const release = (page, version, changes) => page.route(/raw\.githubusercontent\.com\/.*\/release\/site\//, (r) => {
  const body = r.request().url().includes("version.json") ? version : changes;
  return body ? r.fulfill({ json: body, headers: CORS }) : r.fulfill({ status: 404, headers: CORS });
});
// The copy itself is at the newest version in changes.json (at a release, version.json is one ahead).
const here = (page) => page.route(/github\.io\/.*\/site\/version\.json/, (r) => r.fulfill({ json: { version: old()[0].version, date: old()[0].date, notes: [] } }));
const entry = (page, v) => page.locator("#log section").filter({ has: page.locator("h2", { hasText: v }) });

test("no version is missing from changes.json", async ({ isMobile }) => {
  test.skip(isMobile, "no page: once is enough");
  // The last number goes up by one at each release (forgot scripts/keep-notes.mjs?).
  const last = (v) => Number(v.split(".")[2]), log = old();
  expect(last(read("site/version.json").version) - last(log[0].version)).toBeLessThanOrEqual(1);
  // 1.0.1 → 1.1.2: both numbers went up.
  log.slice(1).forEach((v, i) => expect(last(log[i].version) - last(v.version), log[i].version).toBe(1));
});

test("every version, with a Worker update only where there was one", async ({ page }, info) => {
  await here(page);
  await release(page, null, null); // a release from before the change log
  await page.goto(SITE + "change-log.html");
  await expect(page.locator("#log section")).toHaveCount(old().length);
  await expect(entry(page, "1.3.12").locator("h3")).toHaveText(["Web update", "Worker update"]);
  await expect(entry(page, "1.3.13").locator("h3")).toHaveText(["Web update"]);
  await expect(entry(page, "1.0.0").locator("h3")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath("change-log.png") });
});

test("a new release shows by itself, without what it carries over", async ({ page }) => {
  await here(page);
  await release(page, next(), null);
  await page.goto(SITE + "change-log.html");
  const top = page.locator("#log section").first();
  await expect(top.locator("h2")).toContainText(after(0));
  await expect(top.locator("li")).toHaveText(["Brand new."]);
  await expect(top.locator("h3")).toHaveText(["Web update"]);
  await release(page, next({ version: after(1), worker: 5, workerNotes: ["From the Worker."] }), null);
  await page.reload();
  await expect(top.locator("h3")).toHaveText(["Web update", "Worker update"]);
  await expect(top.locator("li")).toHaveText(["Brand new.", "From the Worker."]);
});

test("no signal: says so", async ({ page }) => {
  await page.route(/(version|changes)\.json/, (r) => r.abort());
  await page.goto(SITE + "change-log.html");
  await expect(page.locator("#msg")).toContainText("Couldn't load the change log");
});

test("keep-notes.mjs keeps a version once", async ({ isMobile }) => {
  test.skip(isMobile, "no page: once is enough");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notes-")), log = () => JSON.parse(fs.readFileSync(path.join(dir, "site/changes.json")));
  fs.mkdirSync(path.join(dir, "site"));
  fs.writeFileSync(path.join(dir, "site/changes.json"), JSON.stringify(old()));
  fs.writeFileSync(path.join(dir, "site/version.json"), JSON.stringify(next()));
  for (let i = 0; i < 2; i++) execFileSync("node", [path.join(REPO, "scripts/keep-notes.mjs")], { cwd: dir });
  expect(log()).toHaveLength(old().length + 1);
  expect(log()[0]).toEqual({ version: after(0), date: "2027-01-02", notes: ["Brand new."] });
});

test.describe("signed in", () => {
  test.use({ who: "rider" });
  test("opens from Update in Base Camp, and back", async ({ page }, info) => {
    await mock.reset();
    await page.goto(SITE + "admin.html");
    const link = page.locator("#worker-update").getByRole("link", { name: "Change log" });
    await link.scrollIntoViewIfNeeded();
    await page.locator("#worker-update").screenshot({ path: info.outputPath("base-camp.png") });
    await link.click();
    await expect(page.locator("h1")).toHaveText("Change log");
    await page.getByRole("link", { name: "Base Camp" }).click();
    await expect(page).toHaveURL(/admin\.html/);
  });
});
