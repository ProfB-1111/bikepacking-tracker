// Messages, kudos, photo votes, thoughts on the day, the Rides page and "Show in
// Rides" (issues 33, 40, 41): the Worker's side, then the pages.
import fs from "node:fs";
import path from "node:path";
import { test, expect, expectClean, SITE, KIT, REPO, mock } from "../lib/site.mjs";
import { seedRide as seed } from "../lib/seed.mjs";
import { drivePhotos, FOLDER } from "../lib/photos.mjs";

// Newer than the kit's 1.3.14. These skip by themselves on a copy of the kit
// without them, and run again as soon as it has them.
const site = (f) => fs.readFileSync(path.join(REPO, "site", f), "utf8");
const NO_PHONE_FIVE = KIT && !site("index.html").includes("msgs-more");
const NO_OWN = KIT && !site("js/social.js").includes("removeMessage");
const NO_WINDOW = KIT && !site("js/admin-social.js").includes("so-window");

// The kit's riders type their name in Base Camp; the tracker's is in its Worker.
async function seedRide(...a) {
  const ride = await seed(...a);
  if (KIT) await mock.admin("PUT", "/admin/rider", { name: "Evan" });
  return ride;
}
const WORKER = `http://127.0.0.1:${process.env.MOCK_PORT || 8787}`;
const dev = (n) => `d${String(n).padStart(15, "0")}`;
const today = () => new Date().toISOString().slice(0, 10);
let addr = 0;
async function post(ride, what, body, ip = `10.0.${++addr >> 8}.${addr & 255}`) {
  const res = await fetch(`${WORKER}/rides/${ride.id}/${what}`, { method: "POST", body: JSON.stringify(body), headers: { "CF-Connecting-IP": ip } });
  return { status: res.status, ...(await res.json()) };
}
const social = (ride) => mock.get(`/rides/${ride.id}/social`);
const say = (ride, name, text, ip) => post(ride, "messages", { device: dev(1), name, text }, ip);

test.describe("Worker", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "no page: once is enough"));

  test("30 people at the same moment: every kudos and vote counted, once each", async () => {
    const ride = await seedRide();
    const all = await Promise.all(Array.from({ length: 30 }, (_, i) => Promise.all([post(ride, "kudos", { device: dev(i), day: today() }), post(ride, "votes", { device: dev(i), photos: ["photo-aaaaaa", ...(i % 3 ? [] : ["photo-bbbbbb"])] })])));
    expect(all.flat().map((r) => r.status).filter((s) => s >= 300)).toEqual([]);
    // Again from the same browsers: no more than one each.
    await post(ride, "kudos", { device: dev(1), day: today() });
    await post(ride, "votes", { device: dev(1), photos: ["photo-aaaaaa"] });
    await mock.later(120);
    expect((await social(ride)).votes).toEqual({ "photo-aaaaaa": 30, "photo-bbbbbb": 10 });
    expect((await social(ride)).kudos).toEqual({ [today()]: 30 });
    // One takes it back.
    await post(ride, "votes", { device: dev(1), photos: [] });
    await mock.later(120);
    expect((await social(ride)).votes["photo-aaaaaa"]).toBe(29);
    expect(await mock.get(`/rides/${ride.id}/votes`)).toEqual({ votes: { "photo-aaaaaa": 29, "photo-bbbbbb": 10 } });
  });

  test("messages: right away, no links, no bots, not as the rider, an hourly limit, nothing private sent out", async () => {
    const ride = await seedRide();
    expect((await say(ride, "Aunt Jo", "Dry socks <b>tonight</b>, I hope!")).status).toBe(201);
    const d = await social(ride);
    expect(d.messages).toHaveLength(1);
    expect(Object.keys(d.messages[0]).sort()).toEqual(["id", "name", "t", "text"]);
    expect(d.messages[0]).toMatchObject({ name: "Aunt Jo" });
    for (const [name, text] of [["Sam", "see http://spam.example"], ["Sam", "www.spam.example now"], ["", "hi"], ["Sam", ""], ["Evan", "hi"], ["Sam", "x".repeat(301)]]) expect((await say(ride, name, text)).status, `${name}: ${text.slice(0, 30)}`).toBe(400);
    await post(ride, "messages", { device: dev(2), name: "Bot", text: "Buy", website: "filled in" });
    expect((await social(ride)).messages).toHaveLength(1);
    const codes = [];
    for (let i = 0; i < 14; i++) codes.push((await say(ride, "Sam", `Hello ${i}`, "10.9.9.9")).status);
    expect(codes.filter((c) => c === 201)).toHaveLength(12);
    expect(codes.at(-1)).toBe(429);
  });

  test("the day's limit: a friendly no, and the pages still answer", async () => {
    const ride = await seedRide();
    let last;
    for (let i = 0; i < 400; i++) { last = await post(ride, "kudos", { device: dev(i), day: today() }); if (last.status >= 300) break; }
    expect(last.status).toBe(503);
    expect(last.error).toContain("Please come back tomorrow");
    await mock.later(16 * 60);
    const n = (await social(ride)).kudos[today()];
    expect(n).toBeGreaterThan(200);
    expect(n).toBeLessThanOrEqual(350);
    expect((await mock.get(`/rides/${ride.id}/track`)).features.length).toBeGreaterThan(0);
  });

  test("the rider: posts, thoughts, changes and deletes; needs the password", async () => {
    const ride = await seedRide(), base = `/admin/rides/${ride.id}`;
    const { message } = await say(ride, "Dave", "Legend");
    await mock.admin("POST", `${base}/messages`, { text: "Thanks all!" });
    await mock.admin("PUT", `${base}/thoughts`, { day: today(), text: "Rainy" });
    await mock.admin("PUT", `${base}/thoughts`, { day: today(), text: "Rainy, but fun" });
    let d = await social(ride);
    expect(d.messages.map((m) => m.text).sort()).toEqual(["Legend", "Rainy, but fun", "Thanks all!"]);
    expect(d.messages.filter((m) => m.rider)).toHaveLength(2);
    expect(d.messages.find((m) => m.day)).toMatchObject({ day: today(), name: "Evan" });
    await mock.admin("DELETE", `${base}/messages/${message.id}`);
    await mock.admin("PUT", `${base}/thoughts`, { day: today(), text: "" });
    d = await social(ride);
    expect(d.messages.map((m) => m.text)).toEqual(["Thanks all!"]);
    const res = await fetch(`${WORKER}${base}/messages`, { method: "POST", body: JSON.stringify({ text: "hi" }) });
    expect(res.status).toBe(401);
  });

  test("finished ride: messages and votes stay open, kudos don't; deleting the ride takes it all", async () => {
    const ride = await seedRide({ kind: "archived" });
    expect((await post(ride, "kudos", { device: dev(1), day: today() })).status).toBe(409);
    expect((await say(ride, "Dave", "Congratulations!")).status).toBe(201);
    expect((await post(ride, "votes", { device: dev(1), photos: ["photo-aaaaaa"] })).status).toBeLessThan(300);
    await mock.admin("DELETE", `/admin/rides/${ride.id}`);
    expect(Object.keys(await mock.kv()).filter((k) => k.includes(ride.id))).toEqual([]);
  });

  test("the ride list says what the Rides page needs, and stays readable", async () => {
    const ride = await seedRide({ kind: "archived" });
    await mock.admin("PUT", `/admin/rides/${ride.id}`, { photosFolderId: FOLDER, highlight: ["photo-1234", "photo-1234", "bad id!", "photo-5678", "photo-9012", "photo-3456"], hidden: true, card: { m: 1000, from: "2026-07-01", to: "2026-07-02", line: [[[-72, 44], [-71, 44.5]]] } });
    const [r] = await mock.get("/rides");
    expect(r).toMatchObject({ id: ride.id, name: ride.name, archived: true, hidden: true, highlight: ["photo-1234", "photo-5678", "photo-9012"], photosFolderId: FOLDER, card: { m: 1000 } });
    // A changed track: the card is worked out again.
    await mock.admin("PUT", `/admin/rides/${ride.id}`, { excluded: [] }).catch(() => {});
    await mock.admin("PUT", `/admin/rides/${ride.id}`, { highlight: null, hidden: false });
    expect((await mock.get("/rides"))[0]).toMatchObject({ hidden: false, highlight: null });
  });
});

// ---------- the pages ----------

const PHOTOS = ["photo-one-0001", "photo-two-0002", "photo-three-03", "photo-four-004"];
async function withPhotos(context, kind = "live") {
  const ride = await seedRide({ kind });
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { photosFolderId: FOLDER });
  const t0 = Date.parse(ride.pings[2].t);
  await drivePhotos(context, PHOTOS.map((id, i) => ({ id, t: t0 + i * 20 * 60e3, video: i === 3 })));
  return ride;
}
const key = (id) => id.slice(-12);
const vote = async (ride, counts) => {
  const most = Math.max(...Object.values(counts));
  for (let i = 0; i < most; i++) await post(ride, "votes", { device: dev(500 + i), photos: Object.entries(counts).filter(([, n]) => n > i).map(([id]) => key(id)) });
  await mock.later(120);
};
const openMessages = async (page, info) => { if (info.project.name === "desktop") await page.locator("#msgs-bar").click(); };
const innerRight = (page, b) => page.viewportSize().width - b.x - b.width;
const noSideways = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

test("live map: read, write, be remembered; the rider's in orange", async ({ page, log }, info) => {
  const ride = await seedRide();
  await say(ride, "Aunt Jo", "Dry socks <b>tonight</b>!");
  await mock.admin("PUT", `/admin/rides/${ride.id}/thoughts`, { day: today(), text: "Rainy all day" });
  await page.goto(SITE);
  const box = page.locator("#messages");
  await expect(box).toBeVisible();
  if (info.project.name === "desktop") await expect(page.locator("#msgs-in, .msgs-in").first()).toBeHidden();
  await openMessages(page, info);
  await expect(box.locator(".msg")).toHaveCount(2);
  await expect(box.locator(".msg.rider")).toContainText("Evan · thoughts on the day");
  await expect(box).toContainText("Dry socks <b>tonight</b>!");
  await page.locator("#msgs-text").fill("Go go go");
  await page.locator("#msgs-send").click();
  await expect(page.locator("#msgs-says")).toHaveText("Add your name first.");
  await page.locator("#msgs-name").fill("Sam");
  await page.locator("#msgs-send").click();
  await expect(box.locator(".msg").filter({ hasText: "Go go go" })).toContainText("Sam");
  await expect(page.locator("#msgs-as")).toContainText("Posting as Sam");
  await page.reload();
  await openMessages(page, info);
  await expect(page.locator("#msgs-as")).toContainText("Posting as Sam");
  await expect(page.locator("#msgs-name")).toBeHidden();
  await page.locator("#msgs-change button").click();
  await expect(page.locator("#msgs-name")).toHaveValue("Sam");
  // A web link: the Worker's own words, and the text is still there.
  await page.locator("#msgs-text").fill("see www.example.com");
  await page.locator("#msgs-send").click();
  await expect(page.locator("#msgs-says")).toContainText("links");
  await expect(page.locator("#msgs-text")).toHaveValue("see www.example.com");
  await noSideways(page);
  expect(log.errors).toEqual([]);
});

test("phone: the newest five, a picked day's, and all of them full screen", async ({ page, isMobile, log }) => {
  test.skip(NO_PHONE_FIVE, "this kit doesn't have the newest five yet");
  const ride = await seedRide();
  await mock.admin("PUT", `/admin/rides/${ride.id}/thoughts`, { day: today(), text: "A long day.\n".repeat(40) });
  for (let i = 1; i <= 30; i++) await say(ride, `Rider ${i}`, `Message ${i}.`, `10.0.1.${i}`);
  await mock.later(120);
  await page.goto(SITE);
  const card = page.locator("#messages"), more = page.locator("#msgs-more"), all = page.locator("#msgs-all");
  if (!isMobile) { // as it was: everything, scrolling in the box
    await page.locator("#msgs-bar").click();
    await expect(card.locator(".msg")).toHaveCount(31);
    await expect(more).toBeHidden();
    expect(await page.locator("#msgs-list").evaluate((l) => l.scrollHeight > l.clientHeight)).toBe(true);
    return;
  }
  await expect(card.locator(".msg")).toHaveCount(5);
  expect(await page.locator("#msgs-list").evaluate((l) => [getComputedStyle(l).overflowY, l.scrollHeight - l.clientHeight])).toEqual(["visible", 0]);
  await more.click();
  await expect(all).toBeVisible();
  await expect(all.locator(".msg")).toHaveCount(31);
  await expect(all.getByRole("button", { name: /delete/i })).toHaveCount(0);
  const l = page.locator("#msgs-all-list");
  expect(await l.evaluate((x) => x.scrollHeight > x.clientHeight)).toBe(true);
  const x = await page.locator("#msgs-all-close").boundingBox();
  expect(x.y).toBeLessThan(30);
  expect(innerRight(page, x)).toBeLessThan(30);
  await noSideways(page);
  await page.locator("#msgs-all-close").click();
  await expect(all).toBeHidden();
  await more.click();
  await page.goBack(); // the phone's back button
  await expect(all).toBeHidden();
  await expect(card).toBeVisible();
  // A day without any, then the ride's day; the window opens at it.
  await page.evaluate(() => selectDay("2020-01-01", false));
  await expect(card.locator(".msg")).toHaveCount(0);
  await expect(card).toContainText("No messages for this day.");
  await more.click();
  await expect.poll(() => l.evaluate((el) => { const d = [...el.querySelectorAll(".msg-day")].pop(); return Math.min(Math.abs(d.getBoundingClientRect().top - el.getBoundingClientRect().top), Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop)); })).toBeLessThan(3);
  await page.locator("#msgs-all-close").click();
  // Posting goes back to the newest, with yours in it.
  await page.locator("#msgs-name").fill("Sam");
  await page.locator("#msgs-text").fill("Here!");
  await page.locator("#msgs-send").click();
  await expect(card.locator(".msg")).toHaveCount(5);
  await expect(card.locator(".msg").filter({ hasText: "Here!" })).toBeVisible();
  await page.evaluate(() => selectDay(document.querySelector("#msgs-list .msg-day").dataset.day, false));
  await expect(card.locator(".msg-day")).toHaveCount(1);
  await expect(card.locator(".msg")).toHaveCount(5);
  expect(log.errors).toEqual([]);
});

test.describe("your own messages", () => {
  test.skip(NO_OWN, "not in the kit yet");

  test("the Worker: only the browser that wrote it may change it", async ({ isMobile }) => {
    test.skip(isMobile, "no page: once is enough");
    const ride = await seedRide(), id = (r) => r.message.id;
    const mine = async (n, text) => post(ride, "messages", { device: dev(n), name: `Rider ${n}`, text });
    const a = await mine(1, "First"), b = await mine(2, "Second");
    expect(a.yours).toBe(true);
    const change = (m, body) => post(ride, `messages/${id(m)}`, body);
    const texts = async () => (await social(ride)).messages.map((m) => m.text).sort();
    for (const body of [{ device: dev(2), text: "Mine now" }, { device: dev(2), remove: true }]) expect((await change(a, body)).status).toBe(403);
    for (const body of [{ text: "x" }, { device: dev(1), text: "" }, { device: dev(1), text: "www.spam.example" }, { device: dev(1), text: "x".repeat(301) }]) expect((await change(a, body)).status).toBe(400);
    expect((await post(ride, "messages/000000000abcdef", { device: dev(1), text: "x" })).status).toBe(404);
    expect((await post(ride, "votes/000000000abcdef", { device: dev(1), photos: [] })).status).toBe(405);
    expect(await texts()).toEqual(["First", "Second"]);

    // Right away, also where the list of records still has the old one; same place, same name.
    await mock.lag(true);
    expect((await change(a, { device: dev(1), text: "First, better" })).status).toBe(200);
    expect((await change(b, { device: dev(2), remove: true })).status).toBe(200);
    const look = async () => {
      const { messages } = await social(ride);
      expect(messages).toEqual([{ id: id(a), t: a.message.t, name: "Rider 1", text: "First, better", edited: true }]);
    };
    await look();
    await mock.later(120); // counted again
    await look();
    await mock.lag(false);
    await mock.later(600);
    await post(ride, "kudos", { device: dev(9), day: today() });
    await look();
    await mock.later(600);
    await look();

    // What was taken away is out of storage, and stays away.
    const stored = async () => JSON.stringify([await mock.kv(), await mock.meta()]);
    expect(await stored()).toContain("First, better");
    expect(await stored()).not.toContain("Second");
    expect((await change(b, { device: dev(2), text: "Back" })).status).toBe(404);
    // Nothing that tells who wrote it, in storage or outside.
    expect(await stored()).not.toContain(dev(1));
    // One the rider took away can't be brought back by its writer.
    await mock.admin("DELETE", `/admin/rides/${ride.id}/messages/${id(a)}`);
    expect((await change(a, { device: dev(1), text: "Again" })).status).toBe(404);
    expect(await texts()).toEqual([]);

    // The rider's own; not someone else's, nor without the password.
    const r = await mock.admin("POST", `/admin/rides/${ride.id}/messages`, { text: "Thanks" });
    await mock.admin("PUT", `/admin/rides/${ride.id}/messages/${id(r)}`, { text: "Thanks all" });
    expect((await change(r, { device: dev(1), text: "Hacked" })).status).toBe(404);
    expect((await social(ride)).messages).toMatchObject([{ text: "Thanks all", rider: true, edited: true }]);
    const c = await mine(3, "Third");
    await expect(mock.admin("PUT", `/admin/rides/${ride.id}/messages/${id(c)}`, { text: "Words in their mouth" })).rejects.toThrow("404");
  });

  test("live map: Edit and Delete on yours only, kept after a reload", async ({ page, log }, info) => {
    const ride = await seedRide();
    await say(ride, "Aunt Jo", "Dry socks tonight");
    await page.goto(SITE);
    await openMessages(page, info);
    const card = page.locator("#messages"), own = card.locator(".msg", { hasText: "Sam" });
    await page.locator("#msgs-name").fill("Sam");
    await page.locator("#msgs-text").fill("Go go og");
    await page.locator("#msgs-send").click();
    await expect(own).toBeVisible();
    await expect(card.getByRole("button", { name: "Edit", exact: true })).toHaveCount(1);
    await page.reload();
    await openMessages(page, info);
    await own.getByRole("button", { name: "Edit" }).click();
    const box = own.getByRole("textbox");
    await expect(box).toBeFocused();
    await expect(box).toHaveValue("Go go og");
    // Someone else's comes in meanwhile: what you're typing stays.
    await box.fill("Go go go!");
    await say(ride, "Kim", "Hello from Kim");
    await page.evaluate(() => RideSocial.load());
    await expect(box).toHaveValue("Go go go!");
    await expect(box).toBeFocused();
    await noSideways(page);
    await box.press("Enter");
    await expect(own.locator("p")).toHaveText("Go go go!");
    await expect(own).toContainText("edited");
    await expect(card).toContainText("Hello from Kim");
    expect((await social(ride)).messages.find((m) => m.name === "Sam").text).toBe("Go go go!");
    // Refused: the words stay, with why.
    await own.getByRole("button", { name: "Edit" }).click();
    await box.fill("see www.example.com");
    await own.getByRole("button", { name: "Save" }).click();
    await expect(own).toContainText("links");
    await own.getByRole("button", { name: "Cancel" }).click();
    await expect(own.locator("p")).toHaveText("Go go go!");
    // On the phone's full screen as well.
    if (info.project.name !== "desktop") {
      await page.locator("#msgs-more").click();
      await expect(page.locator("#msgs-all").getByRole("button", { name: "Edit", exact: true })).toHaveCount(1);
      await page.locator("#msgs-all").getByRole("button", { name: "Edit", exact: true }).click();
      await expect(page.locator("#msgs-all").getByRole("textbox")).toBeFocused();
      await page.locator("#msgs-all-close").click();
      await own.getByRole("button", { name: "Cancel" }).click();
    }
    await own.getByRole("button", { name: "Delete" }).click();
    expect((await social(ride)).messages).toHaveLength(3);
    await own.getByRole("button", { name: "Tap again to delete" }).click();
    await expect(own).toHaveCount(0);
    expect((await social(ride)).messages.map((m) => m.name).sort()).toEqual(["Aunt Jo", "Kim"]);
    await page.reload();
    await openMessages(page, info);
    await expect(card.locator(".msg")).toHaveCount(2);
    log.errors.splice(0, log.errors.length, ...log.errors.filter((e) => !/status of 400/.test(e)));
    expect(log.errors).toEqual([]);
  });

  test.describe("signed in", () => {
    test.use({ who: "rider" });
    test("the rider, signed in: their own messages, not the thoughts or other people's", async ({ page }, info) => {
      const ride = await seedRide();
      await say(ride, "Aunt Jo", "Dry socks tonight");
      await mock.admin("PUT", `/admin/rides/${ride.id}/thoughts`, { day: today(), text: "Rainy" });
      await mock.admin("POST", `/admin/rides/${ride.id}/messages`, { text: "Thanks" });
      await page.goto(SITE);
      await openMessages(page, info);
      const edit = page.locator("#messages").getByRole("button", { name: "Edit", exact: true });
      await expect(edit).toHaveCount(1);
      await edit.click();
      await page.locator("#messages .msg").getByRole("textbox").fill("Thanks all");
      await page.locator("#messages .msg").getByRole("button", { name: "Save" }).click();
      await expect(page.locator("#messages .msg", { hasText: "Thanks all" })).toBeVisible();
      expect((await social(ride)).messages.map((m) => m.text)).toContain("Thanks all");
    });
  });
});

test("live map: kudos once a day, kept after a reload", async ({ page }, info) => {
  const ride = await seedRide();
  await page.goto(SITE);
  await openMessages(page, info);
  const k = page.locator("#msgs-kudos");
  await expect(k).toContainText("Kudos today · 0");
  await k.click();
  await expect(k).toContainText("Kudos today · 1");
  await k.click();
  await expect(k).toContainText("Kudos today · 1");
  await expect.poll(async () => Object.values((await social(ride)).kudos)).toEqual([1]);
  await page.reload();
  await openMessages(page, info);
  await expect(k).toHaveAttribute("aria-pressed", "true");
  await expect(k).toContainText("· 1");
});

test("computer: messages and weather take turns", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "computer only");
  await seedRide();
  await page.goto(SITE);
  await expect(page.locator("#weather-pill")).toContainText("°");
  await page.locator("#weather-pill").click();
  await expect(page.locator("#weather-card")).toBeVisible();
  await expect(page.locator("#msgs-bar")).toBeVisible();
  const [bar, card] = [await page.locator("#messages").boundingBox(), await page.locator("#weather-card").boundingBox()];
  expect(card.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  await page.locator("#msgs-bar").click();
  await expect(page.locator("#weather-card")).toBeHidden();
  await page.locator("#weather-pill").click();
  await expect(page.locator("#msgs-form")).toBeHidden();
});

test("live map: crowd favorites, hearts in the pop-up, and off again", async ({ page, context, log }) => {
  const ride = await withPhotos(context);
  await page.goto(SITE);
  const row = page.locator("#favorites .fav");
  await expect(row).toHaveCount(4); // nobody voted yet: the newest photos, empty hearts
  await vote(ride, { [PHOTOS[1]]: 3, [PHOTOS[0]]: 1 });
  await page.reload();
  await expect(row).toHaveCount(3); // topped up with a new one to vote on
  await expect(row.locator(".heart")).toHaveText(["3", "1", "0"]);
  await row.first().locator(".heart").click();
  await expect(row.first().locator(".heart")).toHaveText("4");
  await expect(row.first().locator(".heart")).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(1800); // sent a moment after the last tap
  await mock.later(120);
  await expect.poll(async () => (await social(ride)).votes[key(PHOTOS[1])]).toBe(4);
  // The same heart in the photo's pop-up.
  await row.first().locator(".fav-open").click();
  const beside = () => page.evaluate(() => {
    const p = openPhoto?.content.getBoundingClientRect(), m = document.querySelector(".map-wrap .msgs")?.getBoundingClientRect();
    return !!p && p.width > 0 && (!m || p.right <= m.left || p.top >= m.bottom);
  });
  await page.waitForTimeout(1200);
  await expect.poll(beside).toBe(true); // not under the Messages box
  const pop = page.locator(".photo-nav .heart, .photo-pop .heart, #map .heart").first();
  await expect(pop).toHaveText("4");
  await pop.click();
  await expect(pop).toHaveText("3");
  await expect(row.first().locator(".heart")).toHaveText("3");
  await page.waitForTimeout(1800); // sent a moment after the last tap
  await mock.later(120);
  await expect.poll(async () => (await social(ride)).votes[key(PHOTOS[1])]).toBe(3);
  expect(log.errors).toEqual([]);
});

test("finished ride: photo of the trip, messages open, no kudos button", async ({ page, context }, info) => {
  const ride = await withPhotos(context, "archived");
  await vote(ride, { [PHOTOS[2]]: 2 });
  await page.goto(SITE);
  const card = page.locator("#favorites");
  await expect(card).toContainText("Photo of the trip");
  await expect(card).toContainText("2 votes");
  await openMessages(page, info);
  await expect(page.locator("#msgs-kudos")).toBeHidden();
  await expect(page.locator("#msgs-form")).toBeVisible();
  // The rider's own pick wins.
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { highlight: [PHOTOS[0]] });
  await page.reload();
  await expect(card).toContainText("Evan's pick");
  await card.getByRole("link", { name: /Vote for your favorites/ }).click();
  await expect(page).toHaveURL(/album\.html/);
  await expect(page.locator("#favs")).toBeVisible();
});

test("album: vote, Favorites in the day menu, a photo large and back", async ({ page, context, log }) => {
  const ride = await withPhotos(context);
  await vote(ride, { [PHOTOS[0]]: 2, [PHOTOS[1]]: 5 });
  await page.goto(`${SITE}album.html`);
  await expect(page.locator("#ride-name")).toHaveText(ride.name);
  await expect(page.locator("#count")).toHaveText("4 / 4");
  await expect(page.locator("#vote .heart")).toHaveText("0 votes");
  await page.locator("#vote .heart").click();
  await expect(page.locator("#vote .heart")).toHaveText("1 vote");
  await expect(page.locator("#fav-option")).toHaveText("♥ Favorites · 3");
  await noSideways(page);
  await page.locator("#day-select").selectOption("favorites");
  const cells = page.locator("#favs-grid .fav");
  await expect(cells.locator(".heart")).toHaveText(["5", "2", "1"]);
  await expect(page.locator("#stage")).toBeHidden();
  await cells.first().locator(".fav-open").click();
  await expect(page.locator("#stage")).toBeVisible();
  await expect(page.locator("#vote .heart")).toHaveText("5 votes");
  await page.goBack();
  await expect(page.locator("#favs")).toBeVisible();
  await page.locator("#favs-note button").click();
  await expect(page.locator("#count")).toHaveText("4 / 4");
  expect(log.errors).toEqual([]);
});

test("Rides: live, coming up, postcards; hidden rides aren't there; a card opens the ride", async ({ page, context, log }) => {
  const done = await withPhotos(context, "archived");
  const quiet = await seedRide({ kind: "archived", name: "SystemsTest" });
  const bare = await seedRide({ kind: "archived", name: "No Photos Loop" });
  await seedRide({ kind: "planned", name: "Next One" });
  const live = await seedRide({ kind: "live", name: "Right Now" });
  await mock.admin("PUT", `/admin/rides/${quiet.id}`, { hidden: true });
  await vote(done, { [PHOTOS[0]]: 7 });
  await page.goto(`${SITE}rides.html`);
  await expect(page.locator(".now a")).toHaveText([/Live now\s*Right Now/, /Coming up\s*Next One/]);
  await expect(page.locator(".post")).toHaveCount(2);
  await expect(page.locator("body")).not.toContainText("SystemsTest");
  const card = page.locator(".post").filter({ hasText: done.name });
  await expect(card).toContainText("7 votes");
  await expect(card).toContainText(/\d+(\.\d)? mi · /);
  await expect(card.locator("img")).toBeVisible();
  await expect(page.locator(".post").filter({ hasText: bare.name }).locator(".line.big")).toBeVisible();
  await expect(page.locator("#sum")).toContainText(/2 finished rides · \d+/);
  await noSideways(page);
  await card.locator("a").first().click();
  await expect(page.locator("#ride-name")).toHaveText(done.name);
  // Without asking: the live one; a hidden ride only by its own link.
  await page.goto(SITE);
  await expect(page.locator("#ride-name")).toHaveText(live.name);
  await page.goto(`${SITE}?ride=${quiet.id}`);
  await expect(page.locator("#ride-name")).toHaveText("SystemsTest");
  expect(log.errors).toEqual([]);
});

test("emojis: typed, picked on a computer, saved whole, in names and the rider's posts", async ({ page, context, isMobile, log }) => {
  const ride = await withPhotos(context), rider = "🚵‍♀️", flag = "🇳🇿";
  await page.goto(SITE);
  if (!isMobile) await page.locator("#msgs-bar").click();
  await page.locator("#msgs-name").fill(`${flag} Jo`);
  const text = page.locator("#msgs-text"), button = page.locator("#msgs-emoji");
  await text.fill(`Go ${rider}!`);
  let want = `Go ${rider}!`;
  if (isMobile) await expect(button).toBeHidden(); // the keyboard has them
  else {
    await button.click();
    await expect(page.locator("#msgs-emojis button")).toHaveCount(18);
    await text.evaluate((t) => t.setSelectionRange(3, 3));
    await page.locator("#msgs-emojis").getByRole("button", { name: "🔥" }).click();
    await page.locator("#msgs-emojis").getByRole("button", { name: "⛰️" }).click();
    want = `Go 🔥⛰️${rider}!`;
    await expect(text).toHaveValue(want);
    await expect(text).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#msgs-emojis")).toBeHidden();
  }
  await page.locator("#msgs-send").click();
  const row = page.locator(".msg", { hasText: "Jo" });
  await expect(row.locator("p")).toHaveText(want);
  await expect(row.locator(".msg-face")).toHaveText(flag);
  const long = "🚴".repeat(150); // as many as the box takes
  const send = (body) => fetch(`${WORKER}/rides/${ride.id}/messages`, { method: "POST", body: JSON.stringify({ device: "e".repeat(16), ...body }) });
  expect((await send({ name: "Max", text: long })).status).toBe(201);
  expect((await send({ name: "Max", text: "\u200d\ufe0f" })).status).toBe(400); // nothing to see
  expect((await send({ name: "Evan 🚴", text: "hi" })).status).toBe(400);
  await mock.admin("POST", `/admin/rides/${ride.id}/messages`, { text: `x${"🎉".repeat(1200)}` });
  await mock.later(120);
  const { messages } = await (await fetch(`${WORKER}/rides/${ride.id}/social`)).json();
  expect(messages.map((m) => m.text).sort()).toEqual([want, long, `x${"🎉".repeat(999)}`].sort());
  await noSideways(page);
  expect(log.errors).toEqual([]);
});

for (const who of ["browser", "studio", "ridetracker"]) test(`${who}: past rides from the map and the album`, async ({ page, context }) => {
  await withPhotos(context);
  await page.addInitScript((w) => {
    if (w === "studio") { sessionStorage.setItem("rs.app", "rider"); sessionStorage.setItem("rs.tabs", "1"); }
    if (w === "ridetracker") { sessionStorage.setItem("rs.app", "map"); Object.defineProperty(navigator, "standalone", { value: true }); }
  }, who);
  for (const p of ["", "album.html"]) {
    await page.goto(SITE + p);
    const past = page.locator(".past-rides");
    if (who === "ridetracker") { // it has a Rides tab
      await expect(page.locator(".rs-tabs")).toContainText("Rides");
      await expect(past).toBeHidden();
      continue;
    }
    await expect(past).toBeInViewport();
    await noSideways(page);
    await past.click();
    await expect(page).toHaveURL(/rides\.html$/);
    await expect(page.locator("h1")).toHaveText("Rides");
  }
});

test("the message box grows with the text, says what's left, and Enter posts", async ({ page, context, isMobile }) => {
  const ride = await withPhotos(context);
  await page.goto(SITE);
  if (!isMobile) await page.locator("#msgs-bar").click();
  const text = page.locator("#msgs-text"), tall = () => text.evaluate((t) => [t.offsetHeight, t.scrollHeight - t.clientHeight]);
  await page.locator("#msgs-name").fill("Jo");
  expect((await tall())[0]).toBe(44);
  const words = "A longer message, to see every word of it while writing. ".repeat(2).trim();
  await text.pressSequentially(words);
  const [h, hidden] = await tall();
  expect(h).toBeGreaterThan(80);
  expect(hidden).toBeLessThanOrEqual(1); // all of it in view
  await expect(page.locator("#msgs-left")).toBeHidden();
  await text.fill("x".repeat(280));
  await expect(page.locator("#msgs-left")).toHaveText("20 characters left");
  expect((await tall())[0]).toBeLessThanOrEqual(210);
  await expect(page.locator("#msgs-send")).toBeInViewport();
  await noSideways(page);
  await text.fill(words);
  await text.press("Enter");
  await expect(page.locator(".msg p")).toHaveText(words);
  await expect(text).toHaveValue("");
  expect((await tall())[0]).toBe(44);
  expect((await social(ride)).messages).toHaveLength(1);
});

test("what the votes are for: before and after the first one, not once the rider has picked", async ({ page, context }) => {
  const ride = await withPhotos(context), words = "The top three become this ride's highlight reel.";
  for (const step of ["none", "voted", "picked"]) {
    if (step === "voted") await vote(ride, { [PHOTOS[0]]: 1 });
    if (step === "picked") await mock.admin("PUT", `/admin/rides/${ride.id}`, { highlight: [PHOTOS[1]] });
    for (const [url, sel] of [[SITE, "#favorites"], [`${SITE}album.html?show=favorites`, "#favs"]]) {
      await page.goto(url);
      await expect(page.locator(sel)).toContainText(step === "none" ? "No votes yet" : /See all/);
      await expect(page.locator(sel).getByText(words)).toHaveCount(step === "picked" ? 0 : 1);
    }
  }
  await noSideways(page);
});

test("three highlight photos: on the postcard and the finished ride, by votes", async ({ page, context, log }) => {
  const ride = await withPhotos(context, "archived");
  const shown = (sel) => page.locator(sel).evaluateAll((l) => l.map((i) => /x(\d)/.exec(i.src)?.[1]));
  for (const [votes, order] of [[{ 2: 1 }, ["2"]], [{ 2: 1, 0: 2 }, ["0", "2"]], [{ 2: 1, 0: 2, 1: 3, 3: 4 }, ["3", "1", "0"]]]) {
    await vote(ride, Object.fromEntries(Object.entries(votes).map(([i, n]) => [PHOTOS[i], n])));
    await page.goto(SITE);
    await expect.poll(() => shown("#favorites .trio img")).toEqual(order);
    await page.goto(`${SITE}rides.html`);
    await expect.poll(() => shown(".post .pics img")).toEqual(order);
  }
  await noSideways(page);
  expect(log.errors).toEqual([]);
});

test.describe("the New strip", () => {
  test.skip(KIT, "not in the kit");
  const until = (context, when) => context.route(/\/site\/(index|album)?(\.html)?(\?.*)?$/, async (r) => {
    const file = /album/.test(r.request().url()) ? "album.html" : "index.html";
    return r.fulfill({ body: fs.readFileSync(new URL(`../../site/${file}`, import.meta.url), "utf8").replace(/data-until="[^"]*"/, `data-until="${new Date(Date.now() + when).toISOString()}"`), contentType: "text/html" });
  });
  const strip = "#news";

  test("on the map and the album, leads to messages and votes, closed for good", async ({ page, context, log }) => {
    await withPhotos(context);
    await until(context, 3600e3);
    await page.goto(SITE);
    await expect(page.locator(strip)).toHaveText(/New: post a message and vote for your favorite photos/);
    // A line of its own: over neither the status nor the map.
    const [n, s, m] = [await page.locator(strip).boundingBox(), await page.locator("#status-line").boundingBox(), await page.locator(".map-wrap").boundingBox()];
    expect(n.y).toBeGreaterThanOrEqual(s.y + s.height);
    expect(m.y).toBeGreaterThanOrEqual(n.y + n.height - 1);
    await noSideways(page);
    await page.locator(strip).getByRole("link").click();
    await expect(page.locator("#msgs-name")).toBeFocused();
    await expect(page.locator("#msgs-name")).toBeInViewport();
    await page.locator(strip).getByRole("button", { name: /vote/ }).click();
    await expect(page.locator("#favorites .heart").first()).toBeInViewport();
    await page.goto(`${SITE}album.html`);
    await expect(page.locator(strip).getByText(/vote for your favorite photos with the ♥/)).toBeVisible();
    await noSideways(page);
    await page.locator(strip).getByRole("link").click();
    await expect(page.locator("#msgs-name")).toBeFocused();
    await expect(page.locator("#msgs-name")).toBeInViewport();
    await page.locator(".news-close").click();
    await expect(page.locator(strip)).toBeHidden();
    await page.goto(`${SITE}album.html`);
    await expect(page.locator("#vote .heart")).toBeVisible();
    await expect(page.locator(strip)).toBeHidden();
    expect(log.errors).toEqual([]);
  });

  test("gone after its last day", async ({ page, context }) => {
    await withPhotos(context);
    await until(context, -1000);
    await page.goto(SITE);
    await expect(page.locator("#favorites .heart").first()).toBeVisible();
    await expect(page.locator(strip)).toBeHidden();
  });
});

test.describe("Base Camp", () => {
  test.use({ who: "rider" });

  const thoughts = (page) => page.locator("#cards").getByLabel("Your thoughts on the day");

  test("thoughts on the day: on Ride Studio's home, right under today", async ({ page, context, log }) => {
    const ride = await seedRide();
    await page.goto(`${SITE}studio.html`);
    await expect(page.locator("#cards > *").nth(0)).toContainText("Today at a glance");
    await expect(page.locator("#cards > *").nth(1)).toContainText("Your thoughts on the day");
    const card = page.locator(".so-thoughts"), says = page.locator(".so-says");
    await thoughts(page).fill("Super rainy, but the miles went by quickly.");
    await expect(page.locator("#cards")).toContainText("Your thoughts on the day");
    // The page works itself out again (other units): same card, same words, still writing.
    await page.evaluate(() => document.dispatchEvent(new Event("tracker:units-changed")));
    await expect(thoughts(page)).toHaveValue(/Super rainy/);
    await page.reload(); // what was typed is still there
    await expect(thoughts(page)).toHaveValue(/Super rainy/);
    // No signal: kept, and it says so.
    const fail = (r) => r.abort();
    await context.route(/\/thoughts$/, fail);
    await card.getByRole("button", { name: "Post", exact: true }).click();
    await expect(says).toContainText("kept on this phone");
    await expect(thoughts(page)).toHaveValue(/Super rainy/);
    await context.unroute(/\/thoughts$/, fail);
    await card.getByRole("button", { name: "Post", exact: true }).click();
    await expect(says).toHaveText("Posted");
    expect((await social(ride)).messages.filter((m) => m.day)).toHaveLength(1);
    await thoughts(page).fill("Rainy.");
    await card.getByRole("button", { name: "Save the change" }).click();
    await expect.poll(async () => (await social(ride)).messages.find((m) => m.day)?.text).toBe("Rainy.");
    await page.reload();
    await expect(thoughts(page)).toHaveValue("Rainy.");
    await noSideways(page);
    log.errors.splice(0, log.errors.length, ...log.errors.filter((e) => !/ERR_FAILED/.test(e)));
    expect(log.errors).toEqual([]);
  });

  test("thoughts of a finished ride: Studio's home and Base Camp", async ({ page }) => {
    const ride = await seedRide({ kind: "archived" });
    await page.goto(`${SITE}studio.html`);
    await expect(page.locator("#cards > *").nth(1)).toContainText("Your thoughts on the day");
    await page.goto(`${SITE}admin.html#ride=${ride.id}`);
    await expect(page.locator("#social-ride").getByLabel("Your thoughts on the day")).toBeVisible();
  });

  test("messages: reply, delete; no thoughts box here", async ({ page, log }) => {
    test.skip(NO_WINDOW, "this kit doesn't have the messages window yet");
    const ride = await seedRide();
    await say(ride, "Dave", "40 miles in that rain?");
    await mock.admin("PUT", `/admin/rides/${ride.id}/thoughts`, { day: today(), text: "Rainy." });
    await page.goto(`${SITE}admin.html`);
    const home = page.locator("#social-home");
    await expect(home).toContainText("Dave");
    await expect(home.locator(".so-msg.rider")).toContainText("Rainy.");
    await expect(home.getByLabel("Your thoughts on the day")).toHaveCount(0);
    const reply = home.locator(".so-reply textarea"), low = (await reply.boundingBox()).height;
    await reply.fill("Thanks Dave! ".repeat(20));
    expect((await reply.boundingBox()).height).toBeGreaterThan(low + 40);
    await reply.fill("Thanks Dave!");
    expect((await reply.boundingBox()).height).toBe(low);
    await home.getByRole("button", { name: "Send" }).click();
    await expect(home.locator(".so-msg")).toHaveCount(3);
    await expect(home.getByRole("button", { name: /^Delete the/ })).toHaveCount(0); // that's in the window
    await noSideways(page);
    expect(log.errors).toEqual([]);
  });

  test("all messages: the last five in Base Camp, the rest in a window; delete and undo", async ({ page, log }) => {
    test.skip(NO_WINDOW, "this kit doesn't have the messages window yet");
    const ride = await seedRide();
    for (let i = 1; i <= 8; i++) await say(ride, `Rider ${i}`, `Message ${i}`, `10.0.0.${i}`);
    await mock.later(120);
    const texts = async () => (await social(ride)).messages.map((m) => m.text).sort();
    await page.goto(`${SITE}admin.html`);
    const home = page.locator("#social-home"), all = page.locator(".so-window");
    await expect(home.locator(".so-msg")).toHaveCount(5);
    await expect(home).toContainText("8 messages");
    const open = async () => { await home.getByRole("button", { name: "See or delete all messages" }).click(); await expect(all).toBeVisible(); };
    await open();
    await expect(all.locator(".so-msg")).toHaveCount(8);
    const del = (i) => all.locator(".so-msg", { hasText: `Message ${i}` }).getByRole("button", { name: "Delete" });
    // An accident, undone: nothing left the page.
    await del(3).click();
    await expect(all.locator("h2")).toHaveText("All messages · 7");
    await all.getByRole("button", { name: "Bring back the message from Rider 3" }).click();
    await expect(del(3)).toBeVisible();
    // Two for real: still undoable, then final with the X.
    await del(2).click();
    await del(5).click();
    expect(await texts()).toHaveLength(8);
    await noSideways(page);
    const x = await all.getByRole("button", { name: /Close/ }).boundingBox(), w = await all.boundingBox();
    expect(x.y - w.y).toBeLessThan(30);
    expect(w.x + w.width - x.x - x.width).toBeLessThan(30);
    await all.getByRole("button", { name: /Close/ }).click();
    await expect(all).toHaveCount(0);
    await expect(home).toContainText("6 messages");
    await expect.poll(texts).toEqual([1, 3, 4, 6, 7, 8].map((i) => `Message ${i}`));
    // The phone's back button closes it as well, and Base Camp stays.
    await open();
    await page.goBack();
    await expect(all).toHaveCount(0);
    await expect(home).toBeVisible();
    // No signal: it comes back.
    await page.route(/\/messages\/[^/]+$/, (r) => r.abort());
    await open();
    await del(1).click();
    await all.getByRole("button", { name: /Close/ }).click();
    await expect(page.locator("#toast")).toContainText("Not deleted");
    await expect(home).toContainText("6 messages");
    await page.unroute(/\/messages\/[^/]+$/);
    // Left without closing: it goes through, at the latest on the next visit.
    await open();
    await del(1).click();
    await page.goto(`${SITE}rides.html`);
    await page.goto(`${SITE}admin.html`);
    await expect.poll(texts).toHaveLength(5);
    await expect(home).toContainText("5 messages");
    log.errors.splice(0, log.errors.length, ...log.errors.filter((e) => !/ERR_FAILED/.test(e)));
    expect(log.errors).toEqual([]);
  });

  test("Show in Rides and the highlight photo, in the ride", async ({ page, context, log }) => {
    const ride = await withPhotos(context, "archived");
    await vote(ride, { [PHOTOS[0]]: 2 });
    await page.goto(`${SITE}admin.html#ride=${ride.id}`);
    const look = page.locator("#social-look");
    await look.getByLabel("Show in Rides").uncheck();
    await expect.poll(async () => (await mock.get("/rides"))[0].hidden).toBe(true);
    await look.getByLabel("Show in Rides").check();
    await expect.poll(async () => (await mock.get("/rides"))[0].hidden).toBe(false);
    await expect(look).toContainText("In the lead: 2 votes.");
    await look.getByLabel("My picks").check();
    for (const i of [2, 0, 1, 3]) await look.locator(".so-pic").nth(i).click(); // the fourth is one too many
    await expect(look.locator('.so-pic[aria-pressed="true"]')).toHaveCount(3);
    await expect(look.locator(".so-pic").nth(2)).toHaveAttribute("data-n", "1");
    await look.locator(".so-pic").nth(0).click(); // and off again
    await expect(look.locator(".trio img")).toHaveCount(2);
    await look.getByRole("button", { name: "Save" }).click();
    await expect.poll(async () => (await mock.get("/rides"))[0].highlight?.length).toBe(2);
    await look.getByLabel("Most votes").check();
    await look.getByRole("button", { name: "Save" }).click();
    await expect.poll(async () => (await mock.get("/rides"))[0].highlight).toBe(null);
    await noSideways(page);
    // The rest of the editor still saves alongside it.
    await page.locator("#f-note").fill("New note");
    await page.locator("#btn-save").click();
    await expect.poll(async () => (await mock.get(`/rides/${ride.id}`)).note).toBe("New note");
    expect(log.errors).toEqual([]);
  });

  test("the rider writes on the live map without a name, and a visit to Rides keeps the card", async ({ page }, info) => {
    const done = await seedRide({ kind: "archived", name: "Done" }), ride = await seedRide();
    await page.goto(SITE);
    await openMessages(page, info);
    await expect(page.locator("#msgs-as")).toContainText("Posting as Evan");
    await page.locator("#msgs-text").fill("Thanks!");
    await page.locator("#msgs-send").click();
    await expect(page.locator(".msg.rider")).toContainText("Thanks!");
    expect((await social(ride)).messages[0]).toMatchObject({ rider: true });
    await page.goto(`${SITE}rides.html`);
    await expect.poll(async () => (await mock.get("/rides")).find((r) => r.id === done.id).card?.m || 0).toBeGreaterThan(1000);
    await expect(page.locator(".post .edit")).toHaveCount(1);
  });
});

// The website goes out before the Worker does, or the Worker is set back.
test.describe("with the Worker from before", () => {
  test.beforeEach(async ({ context }) => {
    await context.route(/workers\.dev\/(rides|admin)/, async (route) => {
      const url = route.request().url();
      if (/\/(social|votes|kudos|messages|thoughts)(\/|$|\?)/.test(url)) return route.fulfill({ status: 404, json: { error: "Not found" }, headers: { "Access-Control-Allow-Origin": "*" } });
      if (!/\/rides(\?|$)/.test(url)) return route.fallback();
      const list = await mock.get("/rides");
      return route.fulfill({ json: list.map(({ hidden, photosFolderId, highlight, card, ...r }) => r), headers: { "Access-Control-Allow-Origin": "*" } });
    });
  });

  test("map, album and Rides work, without the new parts", async ({ page, context, log }) => {
    await seedRide({ kind: "archived", name: "Old Ride" });
    const ride = await withPhotos(context);
    await page.goto(SITE);
    await expect(page.locator("#status-line")).toContainText(/Riding|Done|No update|Not riding/);
    await expect(page.locator("#ride-name")).toHaveText(ride.name);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#messages")).toBeHidden();
    await expect(page.locator("#favorites")).toBeHidden();
    await expect(page.locator("#news")).toBeHidden();
    await page.goto(`${SITE}album.html`);
    await expect(page.locator("#count")).toHaveText("4 / 4");
    await expect(page.locator("#vote")).toBeHidden();
    await expect(page.locator("#fav-option")).toBeDisabled();
    await page.goto(`${SITE}rides.html`);
    await expect(page.locator(".post .line.big")).toBeVisible();
    await expect(page.locator(".post")).not.toContainText("vote");
    expect(log.errors).toEqual([]);
  });

  test.describe("signed in", () => {
    test.use({ who: "rider" });
    test("Base Camp as it was", async ({ page, log }) => {
      const ride = await seedRide();
      await page.goto(`${SITE}admin.html`);
      await expect(page.locator("#next-ride, #btn-edit-rides")).toBeVisible();
      await expect(page.locator("#social-home")).toBeEmpty();
      await page.goto(`${SITE}admin.html?from=workshop#ride=${ride.id}`);
      await expect(page.locator("#ride-title")).toHaveText(ride.name);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("#social-look")).toBeEmpty();
      expect(log.errors).toEqual([]);
    });
  });
});
