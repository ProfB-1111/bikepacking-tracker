// Error shapes match what Google really sends (checked 2026-12-20: a blocked
// website gets a plain ACCESS_DENIED, a wrong key API_KEY_INVALID).
// The Optional guide page "Google's map in the planner": Check my Google key.
import { test, expect, SITE } from "../lib/site.mjs";

const google = (status, reason, message) => (route) => route.fulfill({
  status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  body: JSON.stringify({ error: { code: status, message, status: "PERMISSION_DENIED", details: reason ? [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason }] : [] } }),
});
const CASES = [
  ["website setting", google(403, "ACCESS_DENIED", "Permission denied on the service."), "website setting doesn't include this site", "https://testrider.github.io/*"],
  ["Map Tiles off", google(403, "SERVICE_DISABLED", "Map Tiles API has not been used in project 1 before or it is disabled."), "Map Tiles API isn't turned on", "Enable"],
  ["API restrictions", google(403, "API_KEY_SERVICE_BLOCKED", "Requests to this API tile.googleapis.com method are blocked."), "API restrictions leave out Map Tiles", "Tick"],
  ["bad key", google(400, "API_KEY_INVALID", "API key not valid. Please pass a valid API key."), "Google doesn't know this key", "Copy the key again"],
  ["something else", google(500, "", "Backend error"), "Google refused the key", "Backend error"],
];

test.describe("Check my Google key", () => {
  for (const [name, answer, title, fix] of CASES) {
    test(`says what to fix: ${name}`, async ({ page }) => {
      await page.route("https://tile.googleapis.com/v1/createSession**", answer);
      await page.goto(`${SITE}guide/planner-google.html`);
      await page.locator("#gkey").fill("AIzaTEST");
      await page.locator("#check-tiles").click();
      const r = page.locator("#tiles-result li");
      await expect(r).toHaveClass(/bad/);
      await expect(r).toContainText(title);
      await expect(r).toContainText(fix);
      if (name === "website setting") await page.screenshot({ path: test.info().outputPath("check.png"), fullPage: true });
    });
  }

  test("all good, and no key yet", async ({ page }) => {
    await page.goto(`${SITE}guide/planner-google.html`);
    await expect(page.locator("#referrer")).toHaveText("https://testrider.github.io/*");
    await page.locator("#check-tiles").click();
    await expect(page.locator("#tiles-result li")).toContainText("No Google key yet");
    await page.locator("#gkey").fill("AIzaTEST");
    await page.locator("#check-tiles").click();
    await expect(page.locator("#tiles-result li")).toHaveClass(/ok/);
    await expect(page.locator("#tiles-result li")).toContainText("Map Tiles is on for this key");
  });
});
