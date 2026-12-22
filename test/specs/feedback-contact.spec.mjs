// The Feedback form's optional contact box: what's typed goes to Evan's private
// storage only, never into the public issue. Runs the real feedback Worker with
// an in-memory KV and a fake GitHub.
import { test, expect, SITE, REPO, KIT } from "../lib/site.mjs";
import { MemoryKV } from "../mock/kv.mjs";
import path from "node:path";
import { pathToFileURL } from "node:url";

test.skip(KIT, "the feedback Worker lives in Evan's repo only");
test.use({ who: "rider" });

const RELAY = "https://ride-studio-feedback.benej435.workers.dev";
const CONTACT = "rider@example.com";
const realFetch = globalThis.fetch;
let kv, issues, worker;

test.beforeEach(async () => {
  // Outside test/ there's no "type": "module", so the export can arrive wrapped once more.
  const mod = (await import(pathToFileURL(path.join(REPO, "feedback-worker/feedback.js")).href)).default;
  worker = mod.fetch ? mod : mod.default;
  kv = new MemoryKV();
  issues = [];
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith("https://api.github.com/")) return realFetch(url, init);
    issues.push(JSON.parse(init.body));
    return Response.json({ number: 12, html_url: "https://github.com/ProfB-1111/ride-studio/issues/12" }, { status: 201 });
  };
});
test.afterEach(() => { globalThis.fetch = realFetch; });

const ask = (method, p, body) => worker.fetch(new Request(RELAY + p, { method, body, headers: { Origin: "http://localhost" } }), { GITHUB_TOKEN: "fake", FEEDBACK: kv });

// The page's sends go to the real Worker code; change() can alter the answer.
async function openForm(page, context, change = (x) => x) {
  await context.route(`${RELAY}/**`, async (route) => {
    const res = await ask(route.request().method(), "/feedback", route.request().postData() ?? undefined);
    const out = res.status === 200 && route.request().method() === "POST" ? JSON.stringify(change(await res.json())) : await res.text();
    await route.fulfill({ status: res.status, body: out, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type" } });
  });
  await page.goto(SITE + "admin.html");
  await page.locator(".rs-fb-btn").click();
  await page.getByLabel("Your comments").fill("The map stayed blank");
}
const send = (page) => page.locator("dialog.rs-fb [data-send]").click();
const box = (page) => page.getByLabel("How can I reach you");
const msg = (page) => page.locator("dialog.rs-fb .msg");

test("contact info is kept privately and never in the issue", async ({ page, context }) => {
  await openForm(page, context);
  await box(page).fill(CONTACT);
  await send(page);
  await expect(msg(page)).toContainText("Sent, thank you");
  await expect(msg(page)).not.toContainText("couldn't be saved");
  await expect(box(page)).toHaveValue("");
  expect(await kv.get("contact:issue-12")).toBe(CONTACT);
  expect(issues).toHaveLength(1);
  expect(JSON.stringify(issues[0])).not.toContain(CONTACT);
  expect(issues[0].body).toContain("Contact info: left privately");
  for (const p of ["/", "/contact:issue-12", "/contact/12", "/img/contact:issue-12.png", "/feedback"]) {
    expect(await (await ask("GET", p)).text(), p).not.toContain(CONTACT);
  }
});

test("left empty: sends as before, nothing stored or mentioned", async ({ page, context }) => {
  await openForm(page, context);
  await send(page);
  await expect(msg(page)).toContainText("Sent, thank you");
  expect(Object.keys(kv.dump()).filter((k) => k.startsWith("contact:"))).toEqual([]);
  expect(issues[0].body).not.toContain("Contact info");
});

test("older feedback Worker: still sends, says the contact info wasn't saved", async ({ page, context }) => {
  await openForm(page, context, ({ number, url }) => ({ number, url }));
  await box(page).fill(CONTACT);
  await send(page);
  await expect(msg(page)).toContainText("Sent, thank you");
  await expect(msg(page)).toContainText("contact info couldn't be saved");
  await expect(box(page)).toHaveValue(CONTACT);
});

test("storage trouble: sent once, not reported as failed", async ({ page, context }) => {
  const put = kv.put.bind(kv);
  kv.put = async (k, ...a) => { if (k.startsWith("contact:")) throw new Error("KV down"); return put(k, ...a); };
  await openForm(page, context);
  await box(page).fill(CONTACT);
  await send(page);
  await expect(msg(page)).toContainText("contact info couldn't be saved");
  expect(issues).toHaveLength(1);
});

test("the GitHub form link doesn't carry the contact info", async ({ page, context }) => {
  await openForm(page, context);
  await box(page).fill(CONTACT);
  await page.evaluate(() => { window.open = (u) => { window.__opened = u; }; });
  await page.locator("dialog.rs-fb [data-go]").click();
  const url = await page.evaluate(() => window.__opened);
  expect(decodeURIComponent(url)).toContain("map");
  expect(decodeURIComponent(url)).not.toContain(CONTACT);
});

test("form fits the screen", async ({ page, context }, info) => {
  await openForm(page, context);
  await box(page).fill(CONTACT);
  const r = await page.locator("dialog.rs-fb").evaluate((d) => ({ w: d.scrollWidth - d.clientWidth, h: d.scrollHeight - d.clientHeight }));
  expect(r.w).toBe(0);
  expect(r.h).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}.png` });
});
