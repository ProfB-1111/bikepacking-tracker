// Base Camp → Edit rides: the list of rides, and the daily plan in a ride's settings.
import { readFileSync } from "node:fs";
import { test, expect, expectClean, KIT, REPO, SITE, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";
import { NORMAL_FAILS as BASE_FAILS, TRACKER_KNOWN } from "../lib/expected.mjs";
const NORMAL_FAILS = KIT ? BASE_FAILS : [...BASE_FAILS, ...TRACKER_KNOWN];

test.skip(!readFileSync(`${REPO}/site/admin.html`, "utf8").includes("btn-edit-rides"), "this kit doesn't have Edit rides yet");
test.use({ who: "rider", hour: 15 });

const kept = async (id) => JSON.parse((await mock.kv())[`ride:${id}`]);
const plan = { dist: [96560.6, 112654.1], climb: [1828.8, 2438.4], rest: 2, weekStart: 1 };

test("Edit rides lists every ride, the live one first, and goes back step by step", async ({ page, log }) => {
  await seedRide({ kind: "archived", name: "Old ride" });
  await seedRide({ kind: "planned", name: "Next ride" });
  await seedRide({ kind: "live", name: "This ride" });
  await page.goto(SITE + "admin.html");
  await expect(page.locator("#view-list input[type=number]")).toHaveCount(0);
  await page.locator("#btn-edit-rides").click();
  await expect(page.locator("#ride-cards .card b")).toHaveText([/^This ride/, /^Next ride/, /^Old ride/]);
  await page.locator("#ride-cards .card").first().click();
  await expect(page.locator("#ride-title")).toHaveText("This ride");
  await expect(page.locator("#day-plan")).toBeVisible();
  // The phone's back button, then the page's own.
  await page.goBack();
  await expect(page.locator("#view-rides")).toBeVisible();
  await page.goBack();
  await expect(page.locator("#view-list")).toBeVisible();
  await page.locator("#btn-edit-rides").click();
  await page.locator("#ride-cards .card", { hasText: "Old ride" }).click();
  await expect(page.locator("#ride-title")).toHaveText("Old ride");
  await expect(page.locator("#day-plan")).toBeHidden();
  await page.locator("#btn-back").click();
  await expect(page.locator("#view-rides")).toBeVisible();
  await page.locator("#btn-rides-back").click();
  await expect(page.locator("#view-list")).toBeVisible();
  expectClean(log, { allowFailed: NORMAL_FAILS });
});

test("the daily plan is saved with the ride, in miles or km", async ({ page, log }) => {
  const ride = await seedRide({ kind: "planned" });
  await page.goto(`${SITE}admin.html#ride=${ride.id}`);
  await expect(page.locator("#ride-title")).toHaveText(ride.name);
  await expect(page.locator("#btn-save")).toBeDisabled();
  await page.locator("#nr-d0").fill("60");
  await page.locator("#nr-d1").fill("70");
  await page.locator("#nr-e1").fill("8000");
  await page.locator("#nr-plus").click();
  await expect(page.locator("#nr-d1")).toHaveValue("70");
  await page.locator("#day-plan [data-u=metric]").click();
  await expect(page.locator("#nr-d1")).toHaveValue("113");
  await page.locator("#nr-week").selectOption("1");
  await page.locator("#btn-save").click();
  await expect(page.locator("#toast")).toHaveText("Saved");
  const p = (await kept(ride.id)).dayPlan;
  expect(p.dist[1]).toBeCloseTo(112654, 0);
  expect(p).toMatchObject({ rest: 2, weekStart: 1, climb: [null, 2438.4] });
  await page.reload();
  await expect(page.locator("#nr-d1")).toHaveValue("113");
  await expect(page.locator("#nr-rest")).toHaveText("2");
  await expect(page.locator("#nr-week")).toHaveValue("1");
  expectClean(log, { allowFailed: NORMAL_FAILS });
});

test("saving something else keeps the plan; a wrong plan isn't saved; an emptied one goes", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { dayPlan: plan });
  await page.goto(`${SITE}admin.html#ride=${ride.id}`);
  await expect(page.locator("#nr-d1")).toHaveValue("70");
  await page.locator("#f-note").fill("New note");
  await page.locator("#btn-save").click();
  await expect.poll(async () => (await kept(ride.id)).note).toBe("New note");
  expect((await kept(ride.id)).dayPlan).toEqual(plan);
  await page.locator("#nr-d0").fill("90");
  await page.locator("#btn-save").click();
  await expect(page.locator("#toast")).toContainText("more than 'to'");
  expect((await kept(ride.id)).dayPlan).toEqual(plan);
  for (const k of ["d0", "d1", "e0", "e1"]) await page.locator(`#nr-${k}`).fill("");
  await page.locator("#btn-save").click();
  await expect.poll(async () => (await kept(ride.id)).dayPlan).toBeNull();
});

test("a new ride can have its plan from the start", async ({ page }) => {
  await page.goto(`${SITE}admin.html?from=workshop#new`);
  await page.locator("#f-name").fill("Brand new");
  await page.locator("#nr-d1").fill("50");
  await page.locator("#btn-save").click();
  await expect(page.locator("#ride-title")).toHaveText("Brand new");
  const ride = Object.entries(await mock.kv()).find(([k, v]) => k.startsWith("ride:") && v.includes("Brand new"));
  expect(JSON.parse(ride[1]).dayPlan.dist[1]).toBeCloseTo(80467, 0);
});

test("Studio's 'Set a daily plan' opens the plan of that ride", async ({ page }) => {
  const ride = await seedRide({ kind: "live" });
  await page.goto(SITE + "studio.html");
  await page.locator(".to-plan").first().click();
  await expect(page).toHaveURL(new RegExp(`admin\\.html\\?to=plan#ride=${ride.id}$`));
  await expect(page.locator("#day-plan")).toBeInViewport();
  // From a "?": no ride named, so the one being ridden.
  await page.goto(SITE + "rides.html");
  await page.goto(SITE + "admin.html?to=plan");
  await expect(page.locator("#ride-title")).toHaveText(ride.name);
  await expect(page.locator("#day-plan")).toBeInViewport();
});

test("pictures", async ({ page }, info) => {
  test.skip(!process.env.SHOTS, "only for looking");
  await seedRide({ kind: "archived", name: "Vermont Gravel Loop" });
  await seedRide({ kind: "planned", name: "Spring Coast Ride" });
  const ride = await seedRide({ kind: "live", name: "New Zealand South Island Loop 26-27" });
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { dayPlan: { ...plan, rest: 1, weekStart: null } });
  const shot = (n) => page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${n}.png` });
  await page.goto(SITE + "admin.html");
  await page.waitForTimeout(1500);
  await page.locator("#btn-edit-rides").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await shot(1);
  await page.locator("#btn-edit-rides").click();
  await page.locator("#ride-cards .card").first().waitFor();
  await shot(2);
  await page.locator("#ride-cards .card").first().click();
  await page.waitForTimeout(1500);
  await shot(3);
  await page.locator("#day-plan").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await shot(4);
});
