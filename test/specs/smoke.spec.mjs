// Every page opens without script errors, 404s or calls to the real internet,
// for a follower and for the rider, at phone and desktop widths.
import { test, expect, expectClean, SITE, BASE, KIT } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";
import { NORMAL_FAILS as BASE_FAILS, TRACKER_GUIDE_FAILS, TRACKER_KNOWN } from "../lib/expected.mjs";
const NORMAL_FAILS = KIT ? BASE_FAILS : [...BASE_FAILS, ...TRACKER_KNOWN];

const PAGES = [
  ["studio.html", "#cards"],
  ["index.html", "#map"],
  ["album.html", "#map"],
  ["rides.html", "#sum"],
  ["plan/index.html", "#map"],
  ["routes.html", "#map"],
  ["admin.html", "body"],
  ["go.html", "#map"],
  ["offline.html", "body"],
  ["free-map-demo.html", "body"],
  ...(KIT ? [["setup.html", "body"]] : []), // kit only: redirects old setup links
];
const GUIDE = ["index", "copy", "device", "map", "worker", "connect", "check", "first-ride", "optional", "recorded-tracks", "one-tap", "private-map", "planner-google", "everything", "updating", "change", "help", ...(KIT ? ["by-hand"] : [])];

for (const who of ["follower", "rider"]) {
  test.describe(who, () => {
    test.use({ who });
    for (const [p, sel] of PAGES) {
      test(`${p} opens cleanly`, async ({ page, log }) => {
        await seedRide();
        await page.goto(SITE + p);
        await expect(page.locator(sel).first()).toBeVisible();
        await page.waitForLoadState("networkidle");
        expectClean(log, { allowFailed: NORMAL_FAILS });
        // No sideways scrolling on a phone.
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect.soft(over, "page wider than the screen").toBeLessThanOrEqual(1);
      });
    }
  });
}

test("setup guide pages open cleanly", async ({ page, log }) => {
  for (const g of GUIDE) {
    await page.goto(`${SITE}guide/${g}.html`);
    await expect(page.locator("h1").first()).toBeVisible();
  }
  await page.goto(`${BASE}get/`);
  await expect(page.locator("h1").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  expectClean(log, { allowFailed: KIT ? NORMAL_FAILS : [...NORMAL_FAILS, ...TRACKER_GUIDE_FAILS] });
});
