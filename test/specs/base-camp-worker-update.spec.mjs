// Base Camp → Tools and settings → Worker update: starts the GitHub workflow
// through the Worker and shows how it went.
import { test, expect, expectClean, KIT, SITE, mock } from "../lib/site.mjs";
import { NORMAL_FAILS } from "../lib/expected.mjs";

test.skip(KIT, "the kit has its own: kit-one-tap.spec.mjs");
const WORKER = `http://127.0.0.1:${process.env.MOCK_PORT || 8787}`;
const box = (page) => page.locator("#worker-update");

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

  test("update, then undo", async ({ page, log }) => {
    await mock.reset({ GITHUB_TOKEN: "good" });
    await page.goto(SITE + "admin.html");
    const b = box(page);
    await expect(b.locator("#wu-go")).toBeVisible();
    await expect(b.locator("#wu-undo")).toBeHidden(); // nothing to undo yet
    await b.locator("#wu-go").click();
    await expect(b).toContainText("Updating the Worker…");
    await expect(b.locator("#wu-go")).toBeDisabled();
    // Coming back to the page picks the run up again.
    await page.reload();
    await expect(b).toContainText("✅ Worker updated", { timeout: 20000 });
    await expect(b.locator("#wu-go")).toBeEnabled();
    await b.locator("#wu-undo").click();
    await expect(b.locator("#wu-undo")).toHaveText("Tap again to undo");
    await expect(b).toContainText("✅ Worker updated");
    await b.locator("#wu-undo").click();
    await expect(b).toContainText("Putting the old code back…");
    await expect(b).toContainText("✅ Undone", { timeout: 20000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("a red run says so, with the way to GitHub", async ({ page }) => {
    await mock.reset({ GITHUB_TOKEN: "fails" });
    await page.goto(SITE + "admin.html");
    await box(page).locator("#wu-go").click();
    await expect(box(page)).toContainText("❌ The last update didn't work", { timeout: 20000 });
    await expect(box(page).locator("#wu-msg a")).toHaveAttribute("href", "https://github.com/t/t/actions/runs/100");
    await expect(box(page).locator("#wu-go")).toBeEnabled();
  });

  test("undo back to a Worker without this feature: says to check on GitHub", async ({ page }) => {
    await mock.reset({ GITHUB_TOKEN: "good" });
    await mock.admin("POST", "/admin/update-worker", { what: "update" });
    for (let i = 0; i < 3; i++) await mock.admin("GET", "/admin/update-worker");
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
