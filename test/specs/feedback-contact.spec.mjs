// The Feedback form's optional contact box: what's typed goes to Evan's private
// storage only, never into the public issue. Runs the real feedback Worker with
// an in-memory KV and a fake GitHub. The Worker always comes from this repo; the
// form is the tested copy's (tracker or kit).
import { test, expect, SITE } from "../lib/site.mjs";
import { MemoryKV } from "../mock/kv.mjs";

test.use({ who: "rider" });

const RELAY = "https://ride-studio-feedback.benej435.workers.dev";
const CONTACT = "rider@example.com";
const realFetch = globalThis.fetch;
let kv, issues, worker;

test.beforeEach(async () => {
  // Outside test/ there's no "type": "module", so the export can arrive wrapped once more.
  const mod = (await import(new URL("../../feedback-worker/feedback.js", import.meta.url).href)).default;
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
async function relay(page, context, change = (x) => x) {
  await context.route(`${RELAY}/**`, async (route) => {
    const res = await ask(route.request().method(), "/feedback", route.request().postData() ?? undefined);
    const out = res.status === 200 && route.request().method() === "POST" ? JSON.stringify(change(await res.json())) : await res.text();
    await route.fulfill({ status: res.status, body: out, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type" } });
  });
}
async function openForm(page, context, change) {
  await relay(page, context, change);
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

test.describe("Stuck? Ask Evan, before anything is set up", () => {
  test.use({ who: "follower" });

  test("a setup step: opens as Setup help and says which step", async ({ page, context }) => {
    await relay(page, context);
    await page.goto(SITE + "guide/worker.html");
    await page.locator("button.ask").click();
    const form = page.locator("dialog.rs-fb");
    await expect(form.locator('[data-kind="help"]')).toHaveAttribute("aria-pressed", "true");
    await expect(form).toContainText("posted publicly on GitHub");
    await expect(form).toContainText("How can I reach you with the answer?");
    await page.getByLabel("Your comments").fill("I can't find the button");
    await send(page);
    await expect(msg(page)).toContainText("Sent, thank you");
    expect(issues[0].title).toBe("Setup help: I can't find the button");
    const h1 = (await page.locator("main h1").innerText()).replace(/\s+/g, " ").trim();
    expect(issues[0].body).toContain(`- Where: ${h1}`);
  });

  test("a How to job: says which job", async ({ page, context }) => {
    await relay(page, context);
    await page.goto(SITE + "guide/how-to.html#password");
    await page.locator("#password button.ask").click();
    await page.getByLabel("Your comments").fill("Where is Deploy?");
    await send(page);
    await expect(msg(page)).toContainText("Sent, thank you");
    expect(issues[0].body).toContain("- Where: Change your Base Camp password");
  });

  test("no guide page sends riders to an AI", async ({ page }) => {
    for (const p of ["", "help.html", "device.html", "map.html", "worker.html", "connect.html", "check.html", "optional.html", "recorded-tracks.html", "private-map.html", "planner-google.html", "album.html", "one-tap.html", "how-to.html"]) {
      await page.goto(`${SITE}guide/${p}`);
      expect(await page.locator("body").innerHTML(), p).not.toMatch(/ask an ai|chatgpt|AI_HELPER/i);
    }
  });
});

test("switching the kind keeps the text box selected, so the keyboard stays", async ({ page, isMobile }) => {
  await page.goto(`${SITE}studio.html`);
  await page.locator(".rs-fb-btn").click();
  const box = page.locator("dialog.rs-fb textarea"), kind = (k) => page.locator(`dialog.rs-fb [data-kind="${k}"]`);
  const tap = (l) => (isMobile ? l.tap() : l.click());
  await tap(box);
  await page.keyboard.type("The map ");
  await page.evaluate(() => { window.__blurs = 0; document.querySelector("dialog.rs-fb textarea").addEventListener("blur", () => { window.__blurs++; }); });
  for (const k of ["idea", "bug"]) { await tap(kind(k)); await expect(kind(k)).toHaveAttribute("aria-pressed", "true"); await expect(box).toBeFocused(); }
  await page.keyboard.type("is slow");
  await expect(box).toHaveValue("The map is slow");
  expect(await page.evaluate(() => window.__blurs)).toBe(0);
});
