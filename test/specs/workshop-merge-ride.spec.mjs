// Workshop: "Merge another file" offers only the picked ride's files.
import { test, expect, SITE } from "../lib/site.mjs";
import { seedRide, routeLine } from "../lib/seed.mjs";

test.use({ who: "rider", standalone: true });
const seg = (pts) => `<trkseg>${pts.map(([lon, lat, e]) => `<trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`).join("")}</trkseg>`;
const gpx = (name, ...segs) => ({ name: `${name}.gpx`, mimeType: "application/gpx+xml", buffer: Buffer.from(`<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name>${segs.map(seg).join("")}</trk></gpx>`) });
const line = (i) => routeLine(20, [-72.6 + i * 0.05, 44.0]);

test("merge list: this ride's files only", async ({ page }) => {
  const one = await seedRide({ name: "Ride One", pings: false });
  const two = await seedRide({ name: "Ride Two", kind: "planned" });
  await page.goto(SITE + `routes.html?ride=${one.id}`);
  await expect(page.locator("#send-ride")).toHaveValue(one.id);
  const add = async (n, ...files) => { await page.locator("#file-in").setInputFiles(files); await expect(page.locator(".file")).toHaveCount(n); };
  const options = page.locator("#merge-file option");
  await add(1, gpx("one-a", line(0)));
  await page.locator("#send-ride").selectOption(two.id);
  await expect(page.locator(".file")).toHaveCount(0);
  await add(1, gpx("two-a", line(1), line(3)));

  // Nothing else on Ride Two: Ride One's file isn't offered.
  await page.locator(".file .pick", { hasText: "two-a" }).click();
  await expect(options).toHaveText(["No other files on this ride"]);
  await expect(page.locator("#btn-merge-after")).toBeDisabled();

  // "All rides" offers every file.
  await page.locator("#all-rides").check();
  await expect(options).toHaveText([/^one-a/]);
  await page.locator("#all-rides").uncheck();

  // Files split out of a ride's file stay on that ride, so they can be merged back.
  await page.locator("#btn-split-all").click();
  await expect(page.locator(".file")).toHaveCount(2);
  await page.locator(".file .pick", { hasText: "part 1" }).click();
  await expect(options).toHaveText([/^two-a part 2/]);
  await page.locator("#btn-merge-after").click();
  await expect(page.locator("#toast")).toContainText("two-a part 2");
});
