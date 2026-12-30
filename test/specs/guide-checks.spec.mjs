// "Check this step" on setup steps 2, 4 and 5, and Check my GitHub token on
// the Optional page "One-tap maps and updates".
import { test, expect, KIT, SITE, WORKER, ADMIN_PASSWORD, mock } from "../lib/site.mjs";

const typeIn = async (page, id, value) => { await page.locator(`#${id}`).fill(value); await page.locator(`#${id}`).dispatchEvent("input"); };

test("step 2: the MapShare name looks right", async ({ page }) => {
  await page.goto(`${SITE}guide/device.html`);
  await page.locator("#check-s2").click();
  await expect(page.locator("#checks-s2 > li")).toHaveClass(/warn/);
  await typeIn(page, "mapshare", "share.garmin.com/TestRider");
  await page.locator("#check-s2").click();
  await expect(page.locator("#checks-s2 > li")).toHaveClass(/ok/);
  await expect(page.locator("#checks-s2 a")).toHaveAttribute("href", "https://share.garmin.com/TestRider");
  await page.locator(".step-check").first().screenshot({ path: test.info().outputPath("step2.png") });
});

test("step 4: the Worker, storage, password and MapShare", async ({ page }) => {
  test.skip(!KIT, "Evan's Worker has no /config, so the setup checks are kit only");
  await mock.pings([{ t: new Date(Date.now() - 600e3).toISOString().replace(/\.\d+Z/, "Z"), lon: -105.27, lat: 40.01 }]);
  await page.goto(`${SITE}guide/worker.html`);
  await typeIn(page, "worker", WORKER);
  await page.locator("#check-s4").click();
  await expect(page.locator("#done-s4")).toBeVisible();
  const items = page.locator("#checks-s4 > li");
  await expect(items).toHaveCount(4);
  await expect(items.filter({ hasText: "MapShare answers" })).toHaveClass(/ok/);
  await page.locator(".step-check").first().screenshot({ path: test.info().outputPath("step4.png") });
});

test("step 4: a Worker that isn't there yet", async ({ page }) => {
  await page.goto(`${SITE}guide/worker.html`);
  await typeIn(page, "worker", "https://nobody.example.workers.dev");
  await page.locator("#check-s4").click();
  await expect(page.locator("#checks-s4 > li").first()).toContainText("Can't reach the Worker");
  await expect(page.locator("#done-s4")).toBeHidden();
});

test("step 5: settings.js points at the Worker", async ({ page }) => {
  test.skip(!KIT, "Evan's copy has no settings.js");
  await page.goto(`${SITE}guide/connect.html`);
  await page.locator("#check-s5").click();
  await expect(page.locator("#done-s5")).toBeVisible();
  await expect(page.locator("#checks-s5 > li")).toHaveCount(3);
});

test.describe("Check my GitHub token", () => {
  const run = async (page, env) => {
    await mock.reset(env ? { GITHUB_TOKEN: env } : undefined);
    await page.goto(`${SITE}guide/one-tap.html`);
    await page.evaluate((w) => localStorage.setItem("rideTrackerSetup.v1", JSON.stringify({ worker: w })), WORKER);
    await page.reload();
    await page.locator("#token-pw").fill(ADMIN_PASSWORD);
    await page.locator("#check-token").click();
    return page.locator("#checks-token > li").first(); // the kit then checks the Cloudflare key too
  };
  test("no token yet", async ({ page }) => { const r = await run(page); await expect(r).toHaveClass(/warn/); await expect(r).toContainText("doesn't have a GITHUB_TOKEN yet"); });
  test("expired", async ({ page }) => {
    const r = await run(page, "expired");
    await expect(r).toHaveClass(/warn/);
    await expect(r).toContainText("GitHub didn't accept the token");
    await page.locator("#checks-token").screenshot({ path: test.info().outputPath("token-expired.png") });
  });
  test("made for another copy", async ({ page }) => { const r = await run(page, "other-repo"); await expect(r).toHaveClass(/warn/); await expect(r).toContainText("doesn't seem to reach this copy"); });
  test("all good", async ({ page }) => {
    const r = await run(page, "good-token");
    await expect(r).toHaveClass(/ok/);
    await expect(r).toContainText(/expires Dec 1[45], 2027/);
    await page.locator("#checks-token").screenshot({ path: test.info().outputPath("token.png") });
  });
  test("wrong admin password", async ({ page }) => {
    await page.goto(`${SITE}guide/one-tap.html`);
    await page.evaluate((w) => localStorage.setItem("rideTrackerSetup.v1", JSON.stringify({ worker: w })), WORKER);
    await page.reload();
    await page.locator("#token-pw").fill("nope");
    await page.locator("#check-token").click();
    await expect(page.locator("#checks-token > li")).toContainText("didn't accept that admin password");
  });
});
