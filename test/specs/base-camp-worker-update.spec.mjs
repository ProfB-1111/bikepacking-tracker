// Base Camp → Tools and settings → Worker update: starts the GitHub workflow
// through the Worker and shows how it went.
import fs from "node:fs";
import { test, expect, expectClean, KIT, SITE, mock } from "../lib/site.mjs";
import { NORMAL_FAILS } from "../lib/expected.mjs";

test.skip(KIT, "the kit has its own: kit-one-tap.spec.mjs");
const WORKER = `http://127.0.0.1:${process.env.MOCK_PORT || 8787}`;
const box = (page) => page.locator("#worker-update");
const CORS = { "Access-Control-Allow-Origin": "*" };
const NOW = fs.readFileSync(new URL("../../worker/worker.js", import.meta.url), "utf8"), OLD = `// before\n${NOW}`;
// GitHub's public list of runs, and the code at each one: `live` is what the
// last update put in, `before` what an undo puts back.
async function github(page, { live = NOW, before = OLD, down = false } = {}) {
  const asked = [];
  await page.route(/api\.github\.com\/repos\/ProfB-1111\/bikepacking-tracker\/actions/, async (r) => {
    asked.push("runs");
    if (down) return r.fulfill({ status: 403, json: { message: "API rate limit exceeded" }, headers: CORS });
    const last = await mock.admin("GET", "/admin/update-worker");
    // The runs so far, newest first: the mock's latest, then the update before it.
    const runs = last.id ? [{ id: last.id, display_title: last.title, status: last.status, conclusion: last.conclusion, head_sha: "abc123" }, { id: 50, display_title: "Update the Worker", status: "completed", conclusion: "success", head_sha: "abc123" }] : [];
    return r.fulfill({ json: { workflow_runs: runs }, headers: CORS });
  });
  await page.route(/raw\.githubusercontent\.com\/ProfB-1111\/bikepacking-tracker\//, (r) => r.fulfill({ body: r.request().url().includes("/worker-before-update/") ? before : live, headers: CORS }));
  return asked;
}
const ran = async (what = "update") => {
  await mock.admin("POST", "/admin/update-worker", { what });
  for (let i = 0; i < 3; i++) await mock.admin("GET", "/admin/update-worker");
};

test("only for the signed-in rider, only the two choices, one at a time", async ({ isMobile }) => {
  test.skip(isMobile, "no page: once is enough");
  await mock.reset({ GITHUB_TOKEN: "good" });
  for (const method of ["GET", "POST"]) expect((await fetch(`${WORKER}/admin/update-worker`, { method })).status).toBe(401);
  await expect(mock.admin("POST", "/admin/update-worker", { what: "constructor" })).rejects.toThrow("400");
  expect(await mock.admin("GET", "/admin/update-worker")).toMatchObject({ status: "none" });
  expect(await mock.admin("POST", "/admin/update-worker", { what: "update" })).toMatchObject({ ok: true, after: 0 });
  await expect(mock.admin("POST", "/admin/update-worker", { what: "update" })).rejects.toThrow("409");
  // Nothing about the token comes back.
  expect(JSON.stringify(await mock.admin("GET", "/admin/update-worker"))).not.toContain("good");
});

test.describe("signed in", () => {
  test.use({ who: "rider" });

  test("up to date: a green check mark, no button; then undo, and an update is ready", async ({ page, log }, info) => {
    await mock.reset({ GITHUB_TOKEN: "good" });
    await ran();
    const asked = await github(page);
    await page.goto(SITE + "admin.html");
    const b = box(page);
    await expect(b.locator("#wu-state")).toHaveText("✅ Up to date");
    await expect(b).toContainText("Last updated");
    for (const id of ["go", "again"]) await expect(b.locator(`#wu-${id}`)).toBeHidden();
    await b.screenshot({ path: info.outputPath("up-to-date.png") });
    await page.reload(); // what a run put in is remembered
    await expect(b.locator("#wu-state")).toHaveText("✅ Up to date");
    expect(asked).toHaveLength(1);
    await b.locator("#wu-undo").click();
    await expect(b.locator("#wu-undo")).toHaveText("Tap again to undo");
    await expect(b.locator("#wu-state")).toHaveText("✅ Up to date");
    await b.locator("#wu-undo").click();
    await expect(b).toContainText("Putting the old code back…");
    await expect(b.locator("#wu-state")).toHaveText("An update is ready", { timeout: 20000 });
    await expect(box(page)).toHaveCSS("border-top-color", "rgb(74, 123, 224)"); // the update blue, as in the How to steps
    await expect(b).toContainText("the old code is back");
    await expect(b.locator("#wu-go")).toBeEnabled();
    await expect(b.locator("#wu-undo")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("new code: the button, then up to date", async ({ page }, info) => {
    await mock.reset({ GITHUB_TOKEN: "good" });
    await ran();
    await github(page, { live: OLD });
    await page.goto(SITE + "admin.html");
    const b = box(page);
    await expect(b.locator("#wu-state")).toHaveText("An update is ready");
    await expect(b.locator("#wu-undo")).toBeVisible();
    await b.screenshot({ path: info.outputPath("ready.png") });
    await github(page); // the next update puts in the newest
    await b.locator("#wu-go").click();
    await expect(b).toContainText("Updating…");
    await expect(b.locator("#wu-go")).toBeHidden();
    await page.reload(); // coming back to the page picks the run up again
    await expect(b.locator("#wu-state")).toHaveText("✅ Up to date", { timeout: 20000 });
    await expect(b.locator("#wu-go")).toBeHidden();
  });

  test("can't tell: says so, never up to date", async ({ page }, info) => {
    await mock.reset({ GITHUB_TOKEN: "good" });
    await ran();
    await github(page, { down: true });
    await page.goto(SITE + "admin.html");
    const b = box(page);
    await expect(b.locator("#wu-state")).toHaveText("Couldn't check for an update");
    await expect(b.locator("#wu-go")).toBeVisible();
    await b.screenshot({ path: info.outputPath("cant-tell.png") });
    await github(page);
    await b.locator("#wu-again").click();
    await expect(b.locator("#wu-state")).toHaveText("✅ Up to date");
    // No signal, even though it was up to date a moment ago.
    await page.route(/\/admin\/update-worker/, (r) => r.abort());
    await page.reload();
    await expect(b.locator("#wu-state")).toHaveText("Couldn't check for an update");
    await expect(b).toContainText("Check your signal");
    await expect(b.locator("#wu-go")).toBeHidden();
  });

  test("a red run says so, with the way to GitHub; the code from before still counts", async ({ page }) => {
    await mock.reset({ GITHUB_TOKEN: "fails" });
    await ran();
    await github(page, { live: OLD });
    await page.goto(SITE + "admin.html");
    await expect(box(page)).toContainText("❌ The last update didn't work");
    await expect(box(page).locator("#wu-msg a")).toHaveAttribute("href", "https://github.com/t/t/actions/runs/100");
    await expect(box(page).locator("#wu-state")).toHaveText("An update is ready");
    await expect(box(page).locator("#wu-go")).toBeEnabled();
  });

  test("undo back to a Worker without this feature: says to check on GitHub", async ({ page }) => {
    await mock.reset({ GITHUB_TOKEN: "good" });
    await mock.admin("POST", "/admin/update-worker", { what: "update" });
    for (let i = 0; i < 3; i++) await mock.admin("GET", "/admin/update-worker");
    await github(page);
    await page.goto(SITE + "admin.html");
    await box(page).locator("#wu-undo").click();
    await box(page).locator("#wu-undo").click();
    await expect(box(page)).toContainText("Putting the old code back…");
    await page.route(/\/admin\/update-worker/, (r) => r.fulfill({ status: 404, json: { error: "Not found" }, headers: { "Access-Control-Allow-Origin": "*" } }));
    await expect(box(page)).toContainText("The older Worker is back", { timeout: 15000 });
    await expect(box(page).locator("#wu-go")).toBeHidden();
  });

  for (const [name, env, says] of [["no token", undefined, "open it on GitHub"], ["a dead token", { GITHUB_TOKEN: "expired" }, "stopped working"]]) {
    test(`${name}: only the GitHub link`, async ({ page }) => {
      await mock.reset(env);
      await page.goto(SITE + "admin.html");
      await expect(box(page)).toContainText(says);
      await expect(box(page).locator("#wu-go")).toBeHidden();
      await expect(box(page).locator("#wu-github")).toHaveAttribute("href", /actions\/workflows\/update-worker\.yml$/);
    });
  }

  test("an older Worker: only the GitHub link", async ({ page }) => {
    await page.route(/\/admin\/update-worker/, (r) => r.fulfill({ status: 404, json: { error: "Not found" }, headers: { "Access-Control-Allow-Origin": "*" } }));
    await page.goto(SITE + "admin.html");
    await expect(box(page)).toContainText("Run workflow");
    await expect(box(page).locator("#wu-go")).toBeHidden();
  });
});
