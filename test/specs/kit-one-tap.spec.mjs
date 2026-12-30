// Kit only: setup step 7 (GitHub token + Cloudflare key), its check, and Base
// Camp's Worker update, on its own and with the Web Update.
import fs from "node:fs";
import path from "node:path";
import { test, expect, expectClean, KIT, SITE, MOCK, WORKER, ADMIN_PASSWORD, mock } from "../lib/site.mjs";
import { NORMAL_FAILS } from "../lib/expected.mjs";

test.skip(!KIT, "kit only");
test.describe.configure({ timeout: 90_000 });
const CORS = { "Access-Control-Allow-Origin": "*" };
const notFound = (r) => r.fulfill({ status: 404, json: { error: "Not found" }, headers: CORS });
const noSideScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("the file riders copy is the workflow itself", ({ isMobile }) => {
  test.skip(isMobile, "no page: once is enough");
  const read = (f) => fs.readFileSync(path.join(process.env.RS_REPO, f), "utf8");
  expect(read("site/guide/update-worker.yml.txt")).toBe(read(".github/workflows/update-worker.yml"));
});

test.describe("setup step 7", () => {
  const open = async (page, env) => {
    await mock.reset(env ? { GITHUB_TOKEN: env } : undefined);
    await page.goto(`${SITE}guide/one-tap.html`);
    await page.evaluate((w) => localStorage.setItem("rideTrackerSetup.v1", JSON.stringify({ worker: w })), WORKER);
    await page.reload();
  };
  const check = async (page) => { await page.locator("#token-pw").fill(ADMIN_PASSWORD); await page.locator("#check-token").click(); return page.locator("#checks-token > li"); };

  test("the page: links to their copy, keys before names", async ({ page, log }) => {
    await open(page);
    await expect(page.locator("a[data-gh]").first()).toHaveAttribute("href", "https://github.com/testrider/ride-studio/settings/secrets/actions/new");
    const text = await page.locator("main").innerText();
    for (const [first, then] of [["Paste the token into the Value box first", "GITHUB_TOKEN"], ["Paste the key into the Secret box first", "CLOUDFLARE_API_TOKEN"], ["Paste the ID into the Secret box first", "CLOUDFLARE_ACCOUNT_ID"]]) {
      expect(text.indexOf(first), first).toBeGreaterThan(0);
      expect(text.indexOf(first), first).toBeLessThan(text.indexOf(then));
      await expect(page.locator(`button[data-copy="${then}"]`)).toHaveCount(1);
    }
    await noSideScroll(page);
    await page.screenshot({ path: test.info().outputPath("step7.png"), fullPage: true });
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("copies the whole file", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page);
    await page.locator("#older-copy summary").click();
    await noSideScroll(page);
    await page.locator("#copy-uw").click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("name: Update Worker");
  });

  test("all good", async ({ page }) => {
    await open(page, "good");
    const items = await check(page);
    await expect(items.nth(1)).toContainText("Trying the key");
    await expect(page.locator("#done-s7")).toBeVisible({ timeout: 40000 });
    await expect(items).toHaveCount(2);
    await expect(items.nth(1)).toHaveClass(/ok/);
    await page.locator(".step-check").screenshot({ path: test.info().outputPath("good.png") });
  });

  test("Cloudflare says no", async ({ page }) => {
    await open(page, "fails");
    const items = await check(page);
    await expect(items.nth(1)).toHaveClass(/warn/, { timeout: 40000 });
    await expect(items.nth(1)).toContainText("The key didn't work yet");
    await expect(page.locator("#done-s7")).toBeHidden();
    await page.locator(".step-check").screenshot({ path: test.info().outputPath("no.png") });
  });

  test("an older copy or Worker: opens the extra steps", async ({ page }) => {
    await open(page, "good");
    await page.route(/\/admin\/update-worker/, notFound);
    let items = await check(page);
    await expect(items.nth(1)).toContainText("from before this step existed");
    await expect(page.locator("#older-copy")).toHaveAttribute("open", "");
    await page.unroute(/\/admin\/update-worker/);
    await page.route(/\/admin\/update-worker/, (r) => r.fulfill({ json: { status: "missing" }, headers: CORS }));
    await page.locator("#check-token").click();
    await expect(items.nth(1)).toContainText("doesn't have the Update Worker file yet");
  });
});

test("Worker: only for the signed-in rider, only the three choices, one at a time", async ({ isMobile }) => {
  test.skip(isMobile, "no page: once is enough");
  const q = "/admin/update-worker?repo=t/t", post = (what) => mock.admin("POST", "/admin/update-worker", { what, repo: "t/t" });
  await mock.reset();
  expect(await mock.admin("GET", q)).toEqual({ status: "off" });
  await mock.reset({ GITHUB_TOKEN: "other-repo" });
  expect(await mock.admin("GET", q)).toEqual({ status: "missing" });
  await expect(post("update")).rejects.toThrow("502");
  await mock.reset({ GITHUB_TOKEN: "good" });
  for (const method of ["GET", "POST"]) expect((await fetch(`${MOCK}/admin/update-worker`, { method })).status).toBe(401);
  await expect(post("constructor")).rejects.toThrow("400");
  expect(await post("check")).toMatchObject({ ok: true, after: 0 });
  await expect(post("update")).rejects.toThrow("409");
  expect(JSON.stringify(await mock.admin("GET", q))).not.toContain("good");
});

test.describe("Base Camp", () => {
  test.use({ who: "rider" });
  const box = (page) => page.locator("#worker-update");
  // Step 7's check has worked.
  const ready = async () => {
    await mock.reset({ GITHUB_TOKEN: "good" });
    await mock.admin("POST", "/admin/update-worker", { what: "check", repo: "t/t" });
    for (let i = 0; i < 3; i++) await mock.admin("GET", "/admin/update-worker?repo=t/t");
  };

  test("not set up: the way to step 7, no buttons", async ({ page }) => {
    await page.goto(SITE + "admin.html");
    await expect(box(page).locator("#wu-msg a")).toHaveAttribute("href", "guide/one-tap.html");
    await expect(box(page).locator("#wu-go")).toBeHidden();
  });

  test("update, then undo", async ({ page, log }) => {
    await ready();
    await page.goto(SITE + "admin.html");
    await expect(box(page)).toContainText("✅ Ready.");
    await box(page).locator("#wu-go").click();
    await expect(box(page)).toContainText("Updating the Worker…");
    await expect(box(page)).toContainText("✅ Worker updated", { timeout: 20000 });
    await box(page).screenshot({ path: test.info().outputPath("box.png") });
    await box(page).locator("#wu-undo").click();
    await box(page).locator("#wu-undo").click();
    await expect(box(page)).toContainText("✅ Undone", { timeout: 20000 });
    await noSideScroll(page);
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  // A kit release with new Worker code, and this copy's Web Update working.
  const release = async (page, mineWorker) => {
    const mine = JSON.parse(fs.readFileSync(path.join(process.env.RS_REPO, "site/version.json"), "utf8"));
    const next = { ...mine, version: "1.3.99", worker: 99, notes: ["Something new"], workerNotes: ["Something for the Worker"] };
    await page.route(/raw\.githubusercontent\.com\/.*version\.json/, (r) => r.fulfill({ json: next, headers: CORS }));
    if (mineWorker) await page.route(/\/site\/version\.json/, (r) => r.fulfill({ json: next }));
    await page.route(/\/admin\/update(\?|$)/, (r) => r.fulfill({ json: r.request().method() === "POST" ? { ok: true } : { status: "completed", conclusion: "success", created: new Date().toISOString(), url: "https://github.com/t/t" }, headers: CORS }));
  };
  const starts = (page) => { const list = []; page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/admin/update-worker")) list.push(r.postDataJSON().what); }); return list; };

  test("one tap does both", async ({ page }) => {
    await ready(); await release(page);
    const started = starts(page);
    await page.goto(SITE + "admin.html");
    await expect(page.locator("#update-note")).toContainText("with nothing to paste");
    await page.locator("#btn-update-both").click();
    await expect(page.locator("#update-msg")).toContainText("Now the Worker Update");
    await expect(page.locator("#update-msg")).toContainText("Web and Worker Update done.", { timeout: 20000 });
    expect(started).toEqual(["update"]);
    await page.locator("#update-note").screenshot({ path: test.info().outputPath("both.png") });
  });

  test("Web Update alone leaves the Worker alone", async ({ page }) => {
    await ready(); await release(page);
    const started = starts(page);
    await page.goto(SITE + "admin.html");
    await page.locator("#btn-update").click();
    await expect(page.locator("#update-msg")).toContainText("Updated. GitHub is publishing");
    expect(started).toEqual([]);
  });

  test("a waiting Worker Update: one button, paste steps folded away", async ({ page }) => {
    await ready(); await release(page, true);
    await page.addInitScript(() => localStorage.setItem("rs.wantWorker", "99"));
    await page.goto(SITE + "admin.html");
    await expect(page.locator("#btn-worker-auto")).toBeVisible();
    await expect(page.locator("#btn-copy-worker")).toBeHidden();
    await page.locator("#update-note").screenshot({ path: test.info().outputPath("waiting.png") });
    await page.route(/\/config/, (r) => r.fulfill({ json: { workerVersion: 99 }, headers: CORS }));
    await page.locator("#btn-worker-auto").click();
    await expect(page.locator("#auto-msg")).toContainText("Worker Update done", { timeout: 20000 });
  });

  // A rider from before step 7: whatever is missing, the card leads to the setup.
  for (const [name, answer] of [["an older Worker", null], ["no token", { status: "off" }], ["no file", { status: "missing" }]]) {
    test(`${name}: a waiting Worker Update leads to the one-time setup`, async ({ page }) => {
      await release(page, true);
      await page.route(/\/admin\/update-worker/, (r) => (answer ? r.fulfill({ json: answer, headers: CORS }) : notFound(r)));
      await page.goto(SITE + "admin.html");
      await expect(page.locator("#update-note")).toContainText("one-time setup (about 15 minutes)");
      await page.locator("#btn-worker-show").click();
      await expect(page.locator("#btn-worker-auto")).toHaveCount(0);
      await expect(page.locator("#btn-copy-worker")).toBeHidden();
      await page.locator("#update-note").screenshot({ path: test.info().outputPath("setup.png") });
      await page.locator("#update-note summary").click(); // pasting is still possible
      await expect(page.locator("#btn-copy-worker")).toBeVisible();
      await page.locator("#btn-setup-tap").click();
      await expect(page).toHaveURL(/guide\/one-tap\.html#update$/);
      await expect(page.locator("#update")).toHaveAttribute("open", "");
      await expect(page.locator("#older-copy")).toHaveAttribute("open", "");
      await expect(page.locator("#update summary")).toBeInViewport();
      expect(await page.locator("#update summary").evaluate((e) => { const b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.x + 20, b.y + 8)); })).toBe(true); // not under the menu bar
      await page.screenshot({ path: test.info().outputPath("order.png") });
      for (const id of ["part-a", "part-b", "older-copy", "check"]) {
        await page.locator(`#update a[href="#${id}"]`).click();
        await expect(page.locator(`#${id}`)).toBeInViewport();
      }
      await noSideScroll(page);
    });
  }

  test("set up, but the last update failed: the paste steps", async ({ page }) => {
    await mock.reset({ GITHUB_TOKEN: "fails" });
    await mock.admin("POST", "/admin/update-worker", { what: "update", repo: "t/t" });
    for (let i = 0; i < 3; i++) await mock.admin("GET", "/admin/update-worker?repo=t/t");
    await release(page, true);
    await page.addInitScript(() => localStorage.setItem("rs.wantWorker", "99"));
    await page.goto(SITE + "admin.html");
    await expect(page.locator("#btn-copy-worker")).toBeVisible();
    await expect(page.locator("#btn-setup-tap")).toHaveCount(0);
  });

  test("not set up: the update card says what comes after", async ({ page }) => {
    await release(page);
    await page.goto(SITE + "admin.html");
    await expect(page.locator("#update-note")).toContainText("plus a one-time setup");
  });
});
