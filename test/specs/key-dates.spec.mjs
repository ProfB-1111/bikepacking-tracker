// When the rider's keys run out: the date under each key's job on How to, and
// the reminders 30 and 5 days before in Base Camp and Studio.
import fs from "node:fs";
import path from "node:path";
import { seedRide } from "../lib/seed.mjs";
import { test, expect, SITE, REPO, mock } from "../lib/site.mjs";
test.skip(!fs.existsSync(path.join(REPO, "site/js/key-dates.js")), "needs key dates");
const HOW = `${SITE}guide/how-to.html`;
const DAY = 86400000;
// Days from the page's own today (the tests move the clock).
const inDays = (page, n) => page.evaluate((d) => { const t = new Date(); t.setDate(t.getDate() + d); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; }, n);
const setDate = (key, date) => mock.admin("PUT", "/admin/key-dates", { key, date });
const oldWorker = (page) => page.route(/\/admin\/key-dates/, (r) => r.request().method() === "OPTIONS" ? r.fallback() : r.fulfill({ status: 404, json: { error: "Not found" }, headers: { "Access-Control-Allow-Origin": "*" } }));
const github = (page, when) => page.route(/\/admin\/build-maps/, (r) => r.request().method() === "OPTIONS" ? r.fallback() : r.fulfill({ json: when, headers: { "Access-Control-Allow-Origin": "*" } }));

test("the Worker keeps dates only, and refuses anything else", async () => {
  expect(await mock.admin("GET", "/admin/key-dates")).toEqual({});
  expect(await setDate("garmin", "2027-03-01")).toEqual({ garmin: "2027-03-01" });
  expect(await setDate("cloudflare", "2027-04-01")).toEqual({ garmin: "2027-03-01", cloudflare: "2027-04-01" });
  for (const [k, d] of [["garmin", "a-secret-key"], ["garmin", "2027-02-31"], ["password", "2027-02-01"], ["garmin", undefined]]) {
    const r = await setDate(k, d).then((x) => x, (e) => ({ error: String(e) }));
    expect(r.error, `${k} ${d}`).toBeTruthy();
  }
  expect(await setDate("garmin", "")).toEqual({ cloudflare: "2027-04-01" });
});

test.describe("signed in", () => {
  test.use({ who: "rider" });

  test("How to: save a date, change it after an early renewal, remove it", async ({ page }) => {
    await page.goto(`${HOW}#cloudflare-key`);
    const box = page.locator("#cloudflare-key .key-date");
    await expect(box).toContainText("30 days and 5 days before");
    await box.getByRole("button", { name: "1 year from today" }).click();
    await box.getByRole("button", { name: "Save the date" }).click();
    await expect(box).toContainText(/Runs out \w+ \d+, \d{4}\. Reminders: \w+ \d+ and \w+ \d+\./);
    const year = (await mock.admin("GET", "/admin/key-dates")).cloudflare;
    await box.getByRole("button", { name: "Change the date" }).click();
    await expect(box.locator("input")).toHaveValue(year);
    const near = await inDays(page, 20);
    await box.locator("input").fill(near);
    await box.getByRole("button", { name: "Save the date" }).click();
    await expect(box).toContainText(/Reminder: \w+ \d+\./);
    expect((await mock.admin("GET", "/admin/key-dates")).cloudflare).toBe(near);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await box.getByRole("button", { name: "Change the date" }).click();
    await box.getByRole("button", { name: "Remove the reminder" }).click();
    await expect(box.locator("form")).toBeVisible();
    expect(await mock.admin("GET", "/admin/key-dates")).toEqual({});
  });

  test("How to: GitHub's date comes from GitHub, with no box", async ({ page }) => {
    await github(page, { tokenExpires: "2027-12-15T00:00:00Z" });
    await page.goto(`${HOW}#github-key`);
    await expect(page.locator("#github-key .key-date")).toContainText("comes from GitHub");
    await expect(page.locator("#github-key .key-date input")).toHaveCount(0);
  });

  test("Base Camp: at 30 days, put away, back at 5; a new date clears it", async ({ page }) => {
    await seedRide();
    await page.goto(HOW);
    await setDate("cloudflare", await inDays(page, 31));
    await setDate("garmin", await inDays(page, 30));
    await page.goto(`${SITE}admin.html`);
    const note = page.locator("#token-note");
    await expect(note).toContainText("Your Garmin Connect key runs out in 30 days");
    await expect(note.locator(".key-due")).toHaveCount(1);
    await expect(note.locator("a")).toHaveAttribute("href", "guide/how-to.html#garmin-connect");
    await note.getByRole("button", { name: "Remind me 5 days before" }).click();
    await expect(note).toBeHidden();
    await page.goto(`${SITE}studio.html`);
    await expect(page.locator("#needs")).toContainText("Nothing right now");
    // The same key, now 5 days away: hiding it at 30 days doesn't count any more.
    const d = await inDays(page, 5);
    await setDate("garmin", d);
    await page.evaluate((x) => localStorage.setItem("keys.hidden", JSON.stringify({ garmin: x })), d);
    await page.goto(`${SITE}admin.html`);
    await expect(note).toContainText("runs out in 5 days");
    await expect(note.getByRole("button")).toHaveCount(0);
    await page.goto(`${SITE}studio.html`);
    await expect(page.locator("#needs a")).toHaveCount(1);
    await expect(page.locator("#needs a")).toHaveAttribute("href", "guide/how-to.html#garmin-connect");
    await setDate("garmin", await inDays(page, 365));
    await page.goto(`${SITE}admin.html`);
    await expect(page.locator("#view-list")).toBeVisible();
    await expect(note).toBeHidden();
  });

  test("a key that ran out says so, soonest first", async ({ page }) => {
    await page.goto(HOW);
    await github(page, { tokenExpires: new Date((await page.evaluate(() => Date.now())) + 10 * DAY).toISOString() });
    await setDate("cloudflare", await inDays(page, -2));
    await page.goto(`${SITE}admin.html`);
    await expect(page.locator("#token-note .key-due")).toHaveText([/Your Cloudflare key ran out on/, /Your GitHub key runs out in 10 days/]);
  });

  test("a Worker without key dates: pages as before, GitHub still reminds", async ({ page }) => {
    await seedRide();
    await oldWorker(page);
    await page.goto(`${HOW}#cloudflare-key`);
    await expect(page.locator("#cloudflare-key .key-date")).toContainText("Reminders need the latest update");
    await expect(page.locator("#cloudflare-key .key-date input")).toHaveCount(0);
    await github(page, { tokenExpires: new Date((await page.evaluate(() => Date.now())) + 10 * DAY).toISOString() });
    await page.goto(`${SITE}admin.html`);
    await expect(page.locator("#token-note .key-due")).toHaveText([/GitHub key runs out in 10 days/]);
    await page.goto(`${SITE}studio.html`);
    await expect(page.locator("#needs a")).toHaveCount(1);
  });
});

test("not signed in: How to says where to sign in", async ({ page }) => {
  await page.goto(`${HOW}#garmin-connect`);
  await expect(page.locator("#garmin-connect .key-date")).toContainText("sign in to Base Camp");
});
