// The guide's How to page (kit and tracker: each has its own jobs): the list, one job at a time, the ? pop-ups,
// and the links to it from Base Camp.
import { test, expect, SITE, KIT } from "../lib/site.mjs";
import fs from "node:fs";
import path from "node:path";
import { REPO } from "../lib/site.mjs";
const HAS = fs.existsSync(path.join(REPO, "site/guide/how-to.html"));
test.skip(!HAS, "needs the How to page");
const URL_ = `${SITE}guide/how-to.html`;

test("the list opens one job, and Back returns to it", async ({ page }) => {
  await page.goto(URL_);
  await expect(page.locator(".how:visible")).toHaveCount(0);
  await page.locator('#how-list a[href="#update-by-hand"]').click();
  await expect(page.locator("#how-list")).toBeHidden();
  await expect(page.locator(".how:visible")).toHaveCount(1);
  await expect(page.locator("#update-by-hand h1")).toBeVisible();
  await page.goBack();
  await expect(page.locator("#how-list")).toBeVisible();
});

test("every job and link in the list exists, every ? opens its own text and fits the screen", async ({ page }) => {
  await page.goto(URL_);
  const ids = await page.locator("#how-list a[href^='#']").evaluateAll((l) => l.map((a) => a.hash.slice(1)));
  expect(ids.sort()).toEqual((await page.locator(".how").evaluateAll((l) => l.map((a) => a.id))).sort());
  const all = await page.locator("#how-list a").evaluateAll((l) => l.map((a) => a.getAttribute("href")));
  expect(new Set(all).size).toBe(all.length);
  const inside = await page.evaluate(() => [...document.querySelectorAll("main a[href^='#']")].map((a) => a.hash.slice(1)).filter((id) => id && !document.getElementById(id)));
  expect(inside).toEqual([]);
  for (const id of ids) {
    await page.goto(`${URL_}#${id}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    for (const q of await page.locator(`#${id} button.q`).all()) {
      await q.click();
      await expect(page.locator("#how-pop")).toBeVisible();
      await expect(page.locator("#how-pop-body > div")).toHaveCount(1);
      expect(await page.locator("#how-pop").evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
      await page.locator("#how-pop-x").click();
      await expect(page.locator("#how-pop")).toBeHidden();
    }
  }
});

test("links go to the rider's own copy and Worker; a job link in a pop-up works", async ({ page }) => {
  await page.goto(`${URL_}#update`);
  await page.locator("#update button.q").click();
  await page.locator('#how-pop a[href="#update-by-hand"]').click();
  await expect(page.locator("#how-pop")).toBeHidden();
  await expect(page.locator("#update-by-hand a[data-gh]").first()).toHaveAttribute("href", `https://github.com/testrider/${KIT ? "ride-studio/actions/workflows/update.yml" : "bikepacking-tracker/actions/workflows/update-worker.yml"}`);
  await page.goto(`${URL_}#password`);
  await expect(page.locator("#password a[data-cf]")).toHaveAttribute("href", KIT ? /services\/view\/ride-studio\/production$/ : /services\/view\/bikepacking-feed\/production$/);
});

test("tracker: the kit's own jobs are a preview, with no links into GitHub or Cloudflare", async ({ page }) => {
  test.skip(KIT);
  await page.goto(`${URL_}#kit-update-by-hand`);
  await expect(page.locator("#kit-update-by-hand .aside")).toContainText("Preview.");
  await expect(page.locator('[id^="kit-"] a[data-gh], [id^="kit-"] a[data-cf]')).toHaveCount(0);
});

test.describe("Base Camp", () => {
  test.use({ who: "rider" });
  test("How to is first in Tools and settings", async ({ page }) => {
    await page.goto(`${SITE}admin.html`);
    const first = page.locator(".tool-list").first().locator("a").first();
    await expect(first).toContainText("How to");
    await expect(page.locator('[aria-label="Tools"] a[href*="share.garmin.com"]')).toHaveCount(0);
    await expect(page.locator('[aria-label="Your accounts"] a')).toContainText(["Garmin MapShare", "Cloudflare", "GitHub", "Google Cloud"]);
    await first.click();
    await expect(page.locator("#how-list")).toBeVisible();
  });
  test("tracker: a ride's steps start at Edit rides", async ({ page }) => {
    test.skip(KIT);
    await page.goto(`${URL_}#photos`);
    await page.locator('#photos a[href="../admin.html#rides"]').click();
    await expect(page.getByRole("heading", { name: "Edit rides" })).toBeVisible();
  });
});

test("buttons in the steps look like Base Camp's, and are only pictures", async ({ page }) => {
  const css = (l, k) => l.evaluate((e, k) => getComputedStyle(e)[k], k);
  await page.goto(`${URL_}#photos`);
  await expect(page.locator('#photos .look[data-tab="album"] svg')).toHaveCount(1);
  await page.goto(`${URL_}#update`);
  const go = page.locator("#update .look.go");
  const blue = await css(go, "backgroundColor"), green = await css(page.locator("#update .look.ok"), "color");
  await go.click();
  await expect(page.locator("#toast")).toHaveText("This one only shows what to look for.");
  expect(page.url()).toContain("#update");
  await page.goto(`${SITE}admin.html`);
  const real = await page.evaluate(() => { const b = document.querySelector("button.primary"), p = document.createElement("p"); p.className = "wu-state hint ok"; document.body.append(p); return [getComputedStyle(b).backgroundColor, getComputedStyle(p).color]; });
  expect([blue, green]).toEqual(real);
});

test("keeps your place: back to the list, a pop-up, the Guide menu, a reload", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto(URL_);
  const y = () => page.evaluate(() => Math.round(scrollY));
  const to = async (n) => { await page.evaluate((v) => scrollTo(0, v), n); await page.waitForTimeout(100); return y(); };
  const link = page.locator('#how-list a[href="#password"]');
  await link.scrollIntoViewIfNeeded();
  const list = await to(await y() + 60);
  expect(list).toBeGreaterThan(100);
  await link.click();
  await expect.poll(y).toBe(0);
  await to(200); // the job's own place isn't the list's
  await page.goBack();
  await expect.poll(y).toBe(list);
  await link.click();
  await expect.poll(y).toBe(0);
  await page.locator("#password .g-crumb a").click();
  await expect.poll(y).toBe(list);
  await page.reload();
  await expect.poll(y).toBe(list);
  await link.click();
  const q = page.locator("#password button.q").first();
  await q.scrollIntoViewIfNeeded();
  const job = await to(150);
  await q.click();
  await page.locator("#how-pop-x").click();
  expect(await y()).toBe(job);
  await page.goBack();
  await page.goForward();
  await expect.poll(y).toBe(job);
  const menu = page.locator(".g-menu-btn, #g-menu-btn, .g-side summary, summary").filter({ hasText: "Guide menu" });
  await menu.click();
  await page.waitForTimeout(300);
  await menu.click();
  await page.waitForTimeout(300);
  expect(await y()).toBe(job);
});
