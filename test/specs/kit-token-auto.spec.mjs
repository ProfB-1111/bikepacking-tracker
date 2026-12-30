// Kit only: setup step 7 says by itself whether Part A (the GitHub token) is
// needed. Works with every Worker since 1.0: run with WORKER_REPO set too.
import { test, expect, expectClean, KIT, SITE, mock } from "../lib/site.mjs";

test.skip(!KIT, "kit only");
const CORS = { "Access-Control-Allow-Origin": "*" };
const auto = (page) => page.locator("#token-auto");
const steps = (page) => page.locator("#part-a-steps");
const starts = (page) => { const l = []; page.on("request", (r) => { if (r.method() === "POST") l.push(new URL(r.url()).pathname); }); return l; };
const open = async (page, token) => { await mock.reset(token ? { GITHUB_TOKEN: token } : undefined); await page.goto(`${SITE}guide/one-tap.html#update`); };

test.describe("signed in", () => {
  test.use({ who: "rider" });

  test("a working token: Part A is done, asked once a day", async ({ page, log }, info) => {
    const posts = starts(page);
    await open(page, "good");
    await expect(auto(page)).toContainText("Part A is done: your token works");
    await expect(auto(page)).toContainText("It expires Dec 1");
    await expect(page.locator("#token-short")).toContainText("Done already. Go to Part B.");
    await expect(steps(page)).not.toHaveAttribute("open", "");
    await expect(page.locator("#token-again")).toBeHidden();
    await page.screenshot({ path: info.outputPath("top.png") });
    await auto(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("done.png") });
    expect(posts).toEqual(["/admin/update"]);
    await page.reload();
    await expect(auto(page)).toContainText("Part A is done");
    expect(posts).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expectClean(log, { allowFailed: [] });
  });

  for (const [token, says, fix] of [
    [null, "Part A is needed: you don't have a token yet.", "Follow the steps below"],
    ["expired", "Part A is needed: your old token has expired or was deleted.", "already in the list"],
    ["read-only", "Part A is needed: your token can't start jobs in this copy.", "Actions: Read and write"],
    ["other-repo", "Part A is needed: your token can't start jobs in this copy.", "Repository access"],
  ]) {
    test(`token ${token}: Part A is needed`, async ({ page }, info) => {
      await open(page, token);
      await expect(auto(page)).toContainText(says);
      await expect(auto(page)).toContainText(fix);
      await expect(page.locator("#token-short")).toContainText("You need this part");
      await expect(steps(page)).toHaveAttribute("open", "");
      await auto(page).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("needed.png") });
      await mock.reset({ GITHUB_TOKEN: "good" });
      await page.locator("#token-again").click();
      await expect(auto(page)).toContainText("Part A is done");
    });
  }

  test("the Web Update isn't in yet: starts nothing", async ({ page }) => {
    const posts = starts(page);
    await page.route(/raw\.githubusercontent\.com\/.*version\.json/, (r) => r.fulfill({ json: { version: "1.9.99" }, headers: CORS }));
    await open(page, "good");
    await expect(auto(page)).toContainText("Do the Web Update in Base Camp first");
    expect(posts).toEqual([]);
  });

  test("the saved password is wrong", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("admin.pw", "old"));
    await open(page, "good");
    await expect(auto(page)).toContainText("Sign in on Base Camp again");
  });

  test("no answer from the Worker", async ({ page }) => {
    await page.route(/\/admin\/build-maps/, (r) => r.abort());
    await open(page, "good");
    await expect(auto(page)).toContainText("Couldn't reach your Worker");
  });
});

test("signed out: says to sign in", async ({ page }) => {
  const posts = starts(page);
  await open(page, "good");
  await expect(auto(page)).toContainText("Sign in on Base Camp on this device, then open this page again.");
  await expect(page.locator("#token-short")).toContainText("Couldn't check yet");
  expect(posts).toEqual([]);
});
