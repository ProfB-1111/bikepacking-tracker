// The Optional guide page "A photo album for your ride": pick Drive or
// iCloud, see only those steps, and Check my album link.
import { test, expect, SITE, KIT, mock } from "../lib/site.mjs";

const json = (status, body) => (route) => route.fulfill({ status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(body) });
const DRIVE = "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUv?usp=sharing";
const ICLOUD = "https://www.icloud.com/sharedalbum/#B0aGWZuqDGKs2vZ";

test("in the menu and on Optional extras at a glance", async ({ page }) => {
  await page.goto(`${SITE}guide/optional.html`);
  await expect(page.locator('main a[href="album.html"]')).toHaveText("A photo album for your ride");
  await expect(page.locator('#g-side a[href^="album.html"]')).toHaveCount(1);
});

test("choosing a method shows only its steps", async ({ page }) => {
  await page.goto(`${SITE}guide/album.html`);
  await expect(page.locator(".al-drive")).toBeVisible();
  await expect(page.locator(".al-icloud")).toBeHidden();
  await page.getByText("iCloud Shared Album", { exact: false }).first().click();
  await expect(page.locator(".al-icloud")).toBeVisible();
  await expect(page.locator(".al-drive")).toBeHidden();
});

test("not a link, and no link", async ({ page }) => {
  await page.goto(`${SITE}guide/album.html`);
  await page.locator("#check-album").click();
  await expect(page.locator("#album-result > li")).toContainText("No link yet");
  await page.locator("#album-link").fill("https://example.com/photos");
  await page.locator("#check-album").click();
  await expect(page.locator("#album-result > li")).toContainText("doesn't look like an album link");
});

test.describe("kit: asks the Worker", () => {
  test.skip(!KIT, "the tracker's guide is a preview copy with no Worker settings");

  test("Drive folder works: says how to add it to the ride", async ({ page }) => {
    await mock.reset({ GOOGLE_DRIVE_KEY: "AIzaTEST" });
    await page.route("https://www.googleapis.com/drive/v3/files**", json(200, { files: [{ id: "a" }, { id: "b" }, { id: "c" }] }));
    await page.goto(`${SITE}guide/album.html`);
    await page.locator("#album-link").fill(DRIVE);
    await page.locator("#check-album").click();
    const r = page.locator("#album-result > li");
    await expect(r).toHaveClass(/ok/);
    await expect(r).toContainText("Your folder link works");
    await expect(r).toContainText("3 photos");
    await expect(r).toContainText("Edit this ride");
    await expect(r).toContainText("Photo folder");
    await page.screenshot({ path: test.info().outputPath("album-ok.png"), fullPage: true });
  });

  test("Drive folder not shared, key refused, no key", async ({ page }) => {
    await mock.reset({ GOOGLE_DRIVE_KEY: "AIzaTEST" });
    await page.route("https://www.googleapis.com/drive/v3/files**", json(404, { error: { code: 404 } }));
    await page.goto(`${SITE}guide/album.html`);
    await page.locator("#album-link").fill(DRIVE);
    await page.locator("#check-album").click();
    await expect(page.locator("#album-result > li")).toContainText("Anyone with the link");
    await page.route("https://www.googleapis.com/drive/v3/files**", json(403, { error: { code: 403 } }));
    await page.locator("#check-album").click();
    await expect(page.locator("#album-result > li")).toContainText("Google Drive API");
    await expect(page.locator("#album-result > li")).toContainText("https://testrider.github.io/*");
    await mock.reset({});
    await page.locator("#check-album").click();
    await expect(page.locator("#album-result > li")).toContainText("need a Google key");
  });

  test("iCloud album: works, or isn't open yet", async ({ page }) => {
    await page.route("**/icloud-check/**", json(200, { ok: true, name: "Trip", count: 12 }));
    await page.goto(`${SITE}guide/album.html`);
    await page.locator("#album-link").fill(ICLOUD);
    await page.locator("#check-album").click();
    const r = page.locator("#album-result > li");
    await expect(r).toContainText("Your album link works");
    await expect(r).toContainText("12 photos");
    // the iCloud steps show by themselves
    await expect(page.locator(".al-icloud")).toBeVisible();
    await page.route("**/icloud-check/**", json(200, { ok: false, problem: "not-public" }));
    await page.locator("#check-album").click();
    await expect(r).toHaveClass(/warn/);
    await expect(r).toContainText("Anyone with the link");
  });
});
