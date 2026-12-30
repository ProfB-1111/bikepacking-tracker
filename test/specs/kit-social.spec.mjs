// Kit only: what messages, votes and Rides need beyond Evan's tracker: a private
// map, an iCloud album and each rider's own name.
import { test, expect, expectClean, KIT, SITE, MOCK, mock } from "../lib/site.mjs";
import { NORMAL_FAILS } from "../lib/expected.mjs";
import { seedRide } from "../lib/seed.mjs";

test.skip(!KIT, "kit only");
const post = (ride, what, body, headers = {}) => fetch(`${MOCK}/rides/${ride.id}/${what}`, { method: "POST", headers, body: JSON.stringify(body) });
const device = "d000000000000001", day = new Date().toISOString().slice(0, 10);
// Two photos; the ids are like Apple's newer ones, with signs Drive doesn't use.
const IDS = ["A1B2C3D4-0001;IN;AAAA+one=", "A1B2C3D4-0002;IN;BBBB/two="];
const album = (context, t) => context.route(/\/rides\/[^/]+\/icloud/, (r) => r.fulfill({ json: { name: "Trip", items: IDS.map((id, i) => ({ id, name: `p${i}.jpg`, video: false, utcTime: new Date(t + i * 6e5).toISOString(), thumb: `https://maps.gstatic.com/x${i}`, big: `https://maps.gstatic.com/x${i}`, width: 1200, height: 900 })) }, headers: { "Access-Control-Allow-Origin": "*" } }));

test("private map: nothing read or written without the password", async ({ page }) => {
  const ride = await seedRide();
  await mock.admin("PUT", "/admin/viewer", { password: "letmein" });
  for (const what of ["social", "votes"]) expect((await fetch(`${MOCK}/rides/${ride.id}/${what}`)).status).toBe(401);
  for (const [what, body] of [["messages", { name: "Sam", text: "hi" }], ["kudos", { day }], ["votes", { photos: ["aaaaaaaaaaaa"] }]]) {
    expect((await post(ride, what, { device, ...body })).status, what).toBe(401);
    expect((await post(ride, what, { device, ...body }, { "X-View-Key": "letmein" })).status, what).toBeLessThan(300);
  }
  const res = await fetch(`${MOCK}/rides/${ride.id}/social`, { headers: { "X-View-Key": "letmein" } });
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect((await res.json()).messages).toHaveLength(1);
  // The Rides page asks for it too, then works.
  await page.goto(`${SITE}rides.html`);
  await expect(page.locator(".lock-card")).toContainText("This ride is private");
  await page.locator(".lock-card input").fill("letmein");
  await page.locator(".lock-card button").click();
  await expect(page.locator("#now")).toContainText("Green Mountain Loop");
  await page.goto(SITE);
  await expect(page.locator("#messages")).toContainText("Sam");
});

test.describe("rider", () => {
  test.use({ who: "rider" });
  test("the name on the rider's messages: asked in Base Camp, then used everywhere", async ({ page, log }, info) => {
    const ride = await seedRide();
    await mock.admin("POST", `/admin/rides/${ride.id}/messages`, { text: "Rolling" });
    expect((await mock.get(`/rides/${ride.id}/social`))).toMatchObject({ rider: "The rider", messages: [{ name: "The rider" }] });
    await page.goto(`${SITE}admin.html`);
    const box = page.locator("#social-home .so-name");
    await box.locator("input").fill("  Jo ");
    // Typed text must be readable on the dark box.
    expect(await box.locator("input").evaluate((i) => { const l = (c) => c.match(/\d+/g).slice(0, 3).reduce((a, b) => a + +b, 0), s = getComputedStyle(i); return l(s.color) - l(s.backgroundColor); })).toBeGreaterThan(300);
    await page.locator("#social-home .so-card").first().screenshot({ path: info.outputPath("name.png") });
    await box.locator("button").click();
    await expect(box).toContainText("You post as Jo");
    await expect(page.locator("#social-home .so-msg").first()).toContainText("Jo");
    await page.locator("#social-home .so-card").first().screenshot({ path: info.outputPath("named.png") });
    expect((await mock.get(`/rides/${ride.id}/social`))).toMatchObject({ rider: "Jo", messages: [{ name: "Jo" }] });
    expect((await post(ride, "messages", { device, name: "jo!", text: "I'm the rider" })).status).toBe(400);
    expect((await fetch(`${MOCK}/admin/rider`)).status).toBe(401);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expectClean(log, { allowFailed: NORMAL_FAILS });
  });

  test("an iCloud album: votes, the rider's own picks and the card", async ({ page, context }, info) => {
    const ride = await seedRide({ kind: "archived" });
    await mock.admin("PUT", `/admin/rides/${ride.id}`, { photosFolderId: "icloud-B0aGWZuqDGKs2vZ" });
    await album(context, Date.parse(ride.pings[2].t));
    await page.goto(`${SITE}album.html`);
    await page.locator("#vote .heart").click();
    await expect.poll(async () => Object.values((await mock.get(`/rides/${ride.id}/votes`)).votes)).toEqual([1]);
    await page.goto(`${SITE}rides.html`);
    await expect(page.locator(".post")).toContainText("1 vote");
    await expect(page.locator(".post .pics img")).toHaveCount(1);
    const saved = await mock.admin("PUT", `/admin/rides/${ride.id}`, { highlight: [IDS[1], IDS[0]] });
    expect(saved.highlight).toEqual([IDS[1], IDS[0]]);
    await page.reload();
    await expect(page.locator(".post")).toContainText("The rider's picks");
    await expect(page.locator(".post .pics img")).toHaveCount(2);
    await page.screenshot({ path: info.outputPath("rides.png") });
  });
});
