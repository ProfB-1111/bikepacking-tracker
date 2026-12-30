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
    await expect(page.locator(".up-tap a[data-gh]").first()).toHaveAttribute("href", "https://github.com/testrider/ride-studio/settings/secrets/actions/new");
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

  const state = (page) => box(page).locator("#wu-state");
  const note = (page) => page.locator("#update-note");
  const shot = (page, el, name) => el.screenshot({ path: test.info().outputPath(`${name}.png`) });

  // A newer kit release. have: what this copy already has of it ("site", or nothing).
  // The Web part works; the Worker answers with the version it "runs" (live).
  const release = async (page, { have = "", worker = 99 } = {}) => {
    const mine = JSON.parse(fs.readFileSync(path.join(process.env.RS_REPO, "site/version.json"), "utf8"));
    const next = { ...mine, version: "1.9.99", worker, notes: ["Something new"], workerNotes: ["Something for the Worker"] };
    const now = { live: mine.worker, site: have === "site", posts: [], webAt: 0 };
    await page.route(/raw\.githubusercontent\.com\/.*version\.json/, (r) => r.fulfill({ json: next, headers: CORS }));
    await page.route(/github\.io\/.*\/site\/version\.json/, (r) => r.fulfill({ json: now.site ? next : mine }));
    await page.route(/\/config(\?|$)/, async (r) => { const res = await r.fetch({ url: `${MOCK}/config` }); return r.fulfill({ json: { ...(await res.json()), workerVersion: now.live }, headers: CORS }); });
    await page.route(/\/admin\/update(\?|$)/, (r) => {
      if (r.request().method() === "POST") { now.posts.push("site"); now.site = true; now.webAt = Date.now(); return r.fulfill({ json: { ok: true }, headers: CORS }); }
      return r.fulfill({ json: now.webAt ? { status: "completed", conclusion: "success", created: new Date(now.webAt).toISOString(), url: "https://github.com/t/t" } : { status: "none" }, headers: CORS });
    });
    page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/admin/update-worker")) { now.posts.push(r.postDataJSON().what); now.live = r.postDataJSON().what === "undo" ? mine.worker : worker; } });
    return now;
  };

  test("nothing waiting: up to date, no button; the setup is offered", async ({ page, log }) => {
    await page.goto(SITE + "admin.html");
    await expect(state(page)).toHaveText("✅ Up to date");
    await expect(note(page)).toBeHidden();
    for (const id of ["wu-see", "wu-again"]) await expect(page.locator(`#${id}`)).toBeHidden();
    await expect(box(page).locator("#wu-msg a")).toHaveAttribute("href", "guide/one-tap.html");
    await ready();
    await page.reload();
    await expect(state(page)).toHaveText("✅ Up to date");
    await expect(box(page)).not.toContainText("set it up");
    await shot(page, box(page), "up-to-date");
    await noSideScroll(page);
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("no signal: can't check, never up to date", async ({ page }) => {
    await ready();
    await page.route(/raw\.githubusercontent\.com/, (r) => r.abort());
    await page.goto(SITE + "admin.html");
    await expect(state(page)).toHaveText("Couldn't check for an update");
    await shot(page, box(page), "cant-tell");
    await page.unroute(/raw\.githubusercontent\.com/);
    await page.locator("#wu-again").click();
    await expect(state(page)).toHaveText("✅ Up to date");
  });

  test("one Update does both parts, then undo", async ({ page }) => {
    await ready();
    const now = await release(page);
    await page.goto(SITE + "admin.html");
    await expect(note(page)).toContainText("Update available: version 1.9.99");
    for (const t of ["Something new", "Something for the Worker", "about 3 minutes"]) await expect(note(page)).toContainText(t);
    await expect(note(page).locator("button")).toHaveCount(1);
    await expect(state(page)).toHaveText("An update is ready");
    await page.locator("#wu-see").click();
    await expect(page.locator("#btn-update")).toBeInViewport();
    await shot(page, note(page), "available");
    await page.locator("#btn-update").click();
    await expect(page.locator("#update-msg")).toContainText("the last part");
    await expect(page.locator("#update-msg")).toContainText("✓ Updated.", { timeout: 20000 });
    expect(now.posts).toEqual(["site", "update"]);
    await page.locator("#btn-reload").click();
    await expect(state(page)).toHaveText("✅ Up to date");
    await expect(note(page)).toBeHidden();
    await page.locator("#wu-back summary").click();
    await expect(page.locator("#wu-back-web a").first()).toHaveAttribute("href", /undo-update\.yml$/);
    await shot(page, box(page), "undo");
    await page.locator("#wu-undo").click();
    await page.locator("#wu-undo").click();
    await expect(state(page)).toHaveText("An update is ready", { timeout: 30000 });
    await expect(note(page)).toContainText("Update available");
    await expect(page.locator("#wu-back-one")).toBeHidden();
    await noSideScroll(page);
  });

  test("an update of the pages alone: leaves the Worker alone, and its undo isn't offered", async ({ page }) => {
    await ready();
    const now = await release(page, { worker: 4 });
    now.live = 4;
    await page.goto(SITE + "admin.html");
    await expect(note(page)).toContainText("about 2 minutes");
    await expect(note(page)).not.toContainText("Something for the Worker");
    await page.locator("#btn-update").click();
    await expect(page.locator("#update-msg")).toContainText("✓ Updated.");
    expect(now.posts).toEqual(["site"]);
    await page.locator("#btn-reload").click();
    await expect(state(page)).toHaveText("✅ Up to date");
    await page.locator("#wu-back summary").click();
    await expect(page.locator("#wu-back-one")).toBeHidden();
  });

  test("set up, only the Worker's part is waiting: Update", async ({ page }) => {
    await ready();
    await release(page, { have: "site" });
    await page.goto(SITE + "admin.html");
    await expect(note(page).locator("h3")).toHaveText("Update available");
    await expect(page.locator("#btn-copy-worker")).toBeHidden();
    await page.locator("#btn-worker-auto").click();
    await expect(page.locator("#auto-msg")).toContainText("✓ Updated", { timeout: 20000 });
    await expect(note(page)).toBeHidden({ timeout: 10000 });
    await expect(state(page)).toHaveText("✅ Up to date");
  });

  // A rider from before step 7: whatever is missing, the update leads to the setup.
  for (const [name, answer] of [["an older Worker", null], ["no token", { status: "off" }], ["no file", { status: "missing" }]]) {
    test(`${name}: Update, then one more step, the one-time setup`, async ({ page }) => {
      const now = await release(page);
      await page.route(/\/admin\/update-worker/, (r) => (answer ? r.fulfill({ json: answer, headers: CORS }) : notFound(r)));
      await page.goto(SITE + "admin.html");
      await expect(note(page)).toContainText("one more step after it");
      await page.locator("#btn-update").click();
      await expect(page.locator("#update-msg")).toContainText("One more step after the reload");
      expect(now.posts).toEqual(["site"]);
      await page.locator("#btn-reload").click();
      await expect(note(page)).toContainText("One more step to finish the update");
      await expect(state(page)).toHaveText("An update is ready");
      await expect(page.locator("#btn-worker-auto")).toHaveCount(0);
      await expect(page.locator("#btn-copy-worker")).toBeHidden();
      await shot(page, note(page), "one-more-step");
      await note(page).locator("summary").click(); // pasting is still possible
      await expect(page.locator("#btn-copy-worker")).toBeVisible();
      await page.locator("#btn-setup-tap").click();
      await expect(page).toHaveURL(/guide\/one-tap\.html#update$/);
      await expect(page.locator("#update")).toHaveAttribute("open", "");
      await expect(page.locator("#older-copy")).toHaveAttribute("open", "");
      await expect(page.locator("#update summary")).toBeInViewport();
      expect(await page.locator("#update summary").evaluate((e) => { const b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.x + 20, b.y + 8)); })).toBe(true); // not under the menu bar
      await page.screenshot({ path: test.info().outputPath("order.png") });
      for (const id of ["part-a", "part-b", "older-copy", "check"]) {
        await page.locator(`#update a[href="#${id}"]`).first().click();
        await expect(page.locator(`#${id}`)).toBeInViewport();
      }
      await noSideScroll(page);
    });
  }

  test("set up, but the last try failed: try again, or the paste steps", async ({ page }) => {
    await mock.reset({ GITHUB_TOKEN: "fails" });
    await mock.admin("POST", "/admin/update-worker", { what: "update", repo: "t/t" });
    for (let i = 0; i < 3; i++) await mock.admin("GET", "/admin/update-worker?repo=t/t");
    await release(page, { have: "site" });
    await page.goto(SITE + "admin.html");
    await expect(page.locator("#btn-worker-auto")).toHaveText("Try again");
    await expect(page.locator("#btn-copy-worker")).toBeVisible();
    await expect(page.locator("#btn-setup-tap")).toHaveCount(0);
    await expect(box(page)).toContainText("❌ The last update didn't work");
  });

  test("the strip on other pages: one word, one color", async ({ page }) => {
    const now = await release(page);
    const colors = [];
    for (const site of [false, true]) {
      now.site = site;
      await page.goto(SITE + "studio.html");
      await page.evaluate(() => sessionStorage.removeItem("rs.updateBadge"));
      await page.reload();
      const strip = page.locator(".rs-update-badge");
      await expect(strip.locator(".rs-ub-open")).toHaveText(/^● Update available Open ›$/);
      colors.push(await strip.evaluate((e) => getComputedStyle(e).backgroundColor));
      await page.screenshot({ path: test.info().outputPath("strip.png") });
    }
    expect(colors[0]).toBe(colors[1]);
  });

  test("no Web or Worker Update for riders to tell apart", async ({ isMobile }) => {
    test.skip(isMobile, "no page: once is enough");
    const dir = path.join(process.env.RS_REPO, "site");
    for (const f of fs.readdirSync(dir, { recursive: true }).filter((n) => /\.(html|js|json)$/.test(n))) {
      expect(fs.readFileSync(path.join(dir, f), "utf8"), f).not.toMatch(/Web Update|Worker Update/);
    }
  });
});
