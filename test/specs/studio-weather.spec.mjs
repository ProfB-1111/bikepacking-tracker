// The refresh circle on Studio home's Today weather: the phone's position, no ping needed.
import { test, expect, expectClean, SITE, KIT } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";
import { NORMAL_FAILS as BASE_FAILS, TRACKER_KNOWN } from "../lib/expected.mjs";
const NORMAL_FAILS = KIT ? BASE_FAILS : [...BASE_FAILS, ...TRACKER_KNOWN];

const PHONE = { latitude: 44.51, longitude: -72.91 };
const asks = (page) => {
  const list = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.host === "api.open-meteo.com" && u.searchParams.has("current")) list.push(`${u.searchParams.get("latitude")},${u.searchParams.get("longitude")}`); });
  return list;
};
const open = async (page) => { await page.goto(SITE + "studio.html"); await expect(page.locator("#cards")).toContainText("Today at a glance"); };

test.use({ who: "rider" });

test.describe("location allowed", () => {
  test.use({ permissions: ["geolocation"], geolocation: PHONE });

  test("before the first ping: a tap gets the weather, stays on the page, and is remembered", async ({ page, log }) => {
    await seedRide({ kind: "live", pings: false });
    const asked = asks(page);
    await open(page);
    await expect(page.locator("#wx-today")).toContainText("No weather yet");
    expect(asked).toEqual([]);
    const url = page.url();
    await page.locator("#btn-wx").click();
    await expect(page.locator("#wx-today small")).toContainText("W, where you are");
    await expect(page.locator("#wx-today")).toContainText("50°F");
    await expect(page.locator("#btn-wx")).not.toHaveClass(/busy/);
    expect(asked).toEqual(["44.510,-72.910"]);
    expect(page.url()).toBe(url);
    await page.reload();
    await expect(page.locator("#wx-today")).toContainText("50°F");
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("with pings: shows the last ping's weather, a tap moves it to the phone, the ride doesn't move", async ({ page }) => {
    await seedRide({ kind: "live" });
    const asked = asks(page);
    await open(page);
    await expect(page.locator("#wx-today")).toContainText("where you last pinged");
    const ridden = await page.locator(".stats").first().innerText();
    await page.locator("#btn-wx").click();
    await expect(page.locator("#wx-today small")).toContainText("W, where you are");
    expect(asked.at(-1)).toBe("44.510,-72.910");
    expect(await page.locator(".stats").first().innerText()).toBe(ridden);
    expect(await page.evaluate(() => window.__studio.phone)).toBeNull();
  });

  test("no signal: a tap keeps the saved forecast and says how old it is", async ({ page, network }) => {
    await seedRide({ kind: "live", pings: false });
    await open(page);
    await page.locator("#btn-wx").click();
    await expect(page.locator("#wx-today small")).toContainText("W, where you are");
    await network(false);
    await page.locator("#btn-wx").click();
    await expect(page.locator("#wx-today")).toContainText("Forecast as of");
    await expect(page.locator("#wx-today")).toContainText("50°F");
    await network(true);
    await page.locator("#btn-wx").click();
    await expect(page.locator("#wx-today small")).toContainText("W, where you are");
  });
});

test("location refused: says how to allow it, or falls back to the last ping", async ({ page }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (ok, no) => no({ code: 1 }); });
  await seedRide({ kind: "live", pings: false });
  await open(page);
  await page.locator("#btn-wx").click();
  await expect(page.locator("#wx-today")).toContainText("allow location");
  await expect(page.locator("#btn-wx")).not.toHaveClass(/busy/);
});

test("location refused with pings: still refreshes the last ping's weather", async ({ page }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (ok, no) => no({ code: 1 }); });
  await seedRide({ kind: "live" });
  const asked = asks(page);
  await open(page);
  await expect(page.locator("#wx-today")).toContainText("where you last pinged");
  const n = asked.length;
  await page.locator("#btn-wx").click();
  await expect(page.locator("#wx-today")).toContainText("allow location");
  await expect(page.locator("#wx-today")).toContainText("50°F");
  expect(asked.length).toBe(n + 1);
});
