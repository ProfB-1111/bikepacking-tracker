// Photo album: a drag bar between the photo and the map + profile (Evan,
// 2026-12-29), like the Planner's and the Workshop's.
import { test, expect, SITE, mock } from "../lib/site.mjs";
import { seedRide } from "../lib/seed.mjs";

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
// A tall photo, as phones take them: the one that gains most from more height.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600"><rect width="1200" height="1600" fill="#4a7a5a"/><circle cx="600" cy="600" r="300" fill="#e8c46a"/></svg>`;

async function openAlbum(page, context) {
  await page.addInitScript(() => localStorage.setItem("rs.news.messages", "1")); // the "New" strip closed, as after its few days: it takes room from the map
  const ride = await seedRide();
  await mock.admin("PUT", `/admin/rides/${ride.id}`, { photosFolderId: "folder123456789012345" });
  const files = [1, 2, 3].map((n) => {
    const t = Date.now() - (4 - n) * 20 * 60e3;
    return { id: `p${n}`, name: `PXL_${iso(t).replace(/[-:Z]/g, "").replace("T", "_")}123.jpg`, mimeType: "image/jpeg", modifiedTime: iso(t), thumbnailLink: "https://maps.gstatic.com/x=s220" };
  });
  await context.route("https://www.googleapis.com/drive/v3/files?**", (r) => r.fulfill({ json: { files }, headers: { "Access-Control-Allow-Origin": "*" } }));
  await context.route("https://maps.gstatic.com/**", (r) => r.fulfill({ body: svg, contentType: "image/svg+xml" }));
  await page.goto(SITE + `album.html?ride=${ride.id}`);
  await expect(page.locator("#count")).toHaveText("3 / 3");
  await expect.poll(() => page.evaluate(() => document.querySelector("#stage img")?.naturalWidth || 0)).toBeGreaterThan(0);
}
const size = (page, q) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { w: b.width, h: b.height, top: b.top, bottom: b.bottom }; }, q);
async function drag(page, dx, dy) {
  const b = await page.locator("#asplit").boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 }); await page.mouse.up();
}
const shot = async (page, name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }); };

for (const who of ["follower", "rider"]) {
  test.describe(who, () => {
    if (who === "rider") test.use({ who: "rider", standalone: true });

    test("phone: drag down for a bigger photo, down to only the photo, remembered, reset", async ({ page, context }, info) => {
      test.skip(info.project.name !== "phone", "phone only");
      await openAlbum(page, context);
      const img0 = await size(page, "#stage img"), map0 = await size(page, "#map"), pf0 = await size(page, ".profile");
      await shot(page, `${who}-1-before`);
      await drag(page, 0, 100);
      const img1 = await size(page, "#stage img"), map1 = await size(page, "#map");
      expect(img1.h).toBeGreaterThan(img0.h + 90);
      expect(map1.h).toBeLessThan(map0.h - 90);
      expect((await size(page, ".profile")).h).toBeCloseTo(pf0.h, 0); // the profile stays whole
      await page.waitForTimeout(300);
      await shot(page, `${who}-2-bigger`);
      // Remembered, and stepping through photos keeps it.
      await page.reload();
      await expect(page.locator("#count")).toHaveText("3 / 3");
      await expect.poll(async () => Math.abs((await size(page, "#map")).h - map1.h)).toBeLessThan(3);
      await page.locator("#prev").click();
      await expect(page.locator("#count")).toHaveText("2 / 3");
      await expect.poll(async () => Math.abs((await size(page, "#map")).h - map1.h)).toBeLessThan(3);
      // All the way down: only the photo, its buttons and the bar still on the screen.
      await drag(page, 0, 500);
      expect((await size(page, "#wbody")).h).toBe(0);
      const bar = await size(page, "#asplit");
      const floor = await page.evaluate(() => document.querySelector(".rs-tabs")?.getBoundingClientRect().top ?? innerHeight);
      expect(bar.bottom).toBeLessThanOrEqual(floor + 1);
      await shot(page, `${who}-3-only-photo`);
      // And back up, past where it started: a bigger map, the photo never gone.
      await drag(page, 0, -700);
      expect((await size(page, "#map")).h).toBeGreaterThan(map0.h + 50);
      expect((await size(page, "#stage")).h).toBeGreaterThanOrEqual(119);
      await page.locator("#asplit").dblclick();
      expect(Math.abs((await size(page, "#map")).h - map0.h)).toBeLessThan(2);
      expect(await page.evaluate(() => localStorage.getItem("album.split"))).toBeNull();
    });

    test("phone: on a short screen the photo is large before anything is dragged", async ({ page, context }, info) => {
      test.skip(info.project.name !== "phone", "phone only");
      for (const [width, height] of [[393, 660], [375, 553]]) { // iPhones in Safari, with its bars
        await page.setViewportSize({ width, height });
        await openAlbum(page, context);
        await expect.poll(async () => (await size(page, "#stage")).h).toBeGreaterThanOrEqual(width * 0.7 - 13);
        expect((await size(page, "#asplit")).bottom).toBeLessThanOrEqual(height);
      }
    });

    test("computer: drag sideways; arrow keys on the bar don't step the photos", async ({ page, context }, info) => {
      test.skip(info.project.name !== "desktop", "computer only");
      await openAlbum(page, context);
      const v0 = await size(page, ".viewer"), map0 = await size(page, "#map");
      await shot(page, `${who}-computer-1`);
      await drag(page, 180, 0);
      expect((await size(page, ".viewer")).w).toBeGreaterThan(v0.w + 170);
      // The map keeps its height (a caption under it may take a second line).
      expect(Math.abs((await size(page, "#map")).h - map0.h)).toBeLessThan(20);
      await shot(page, `${who}-computer-2`);
      await page.locator("#asplit").focus();
      const w = (await size(page, ".viewer")).w;
      await page.keyboard.press("ArrowLeft");
      expect((await size(page, ".viewer")).w).toBeLessThan(w - 20);
      await expect(page.locator("#count")).toHaveText("3 / 3");
      await drag(page, 900, 0); // the map never disappears here
      expect((await size(page, "#map")).w).toBeGreaterThanOrEqual(259);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight)).toBe(true);
      await page.locator("#asplit").dblclick();
      expect(Math.abs((await size(page, ".viewer")).w - v0.w)).toBeLessThan(2);
    });
  });
}
