/**
 * ride-studio-feedback — Cloudflare Worker that turns the Feedback button in
 * every Ride Studio into an issue on github.com/ProfB-1111/ride-studio, so
 * riders don't need a GitHub account.
 *
 * Only Evan runs this (one copy for everyone). Riders' own Workers never see
 * the GitHub token.
 *
 *   POST /feedback      { kind, text, page, version, details:{...}, image?, contact? }
 *                       → { number, url, contactSaved }
 *   GET  /img/<id>.png  a screenshot sent with feedback (linked in the issue)
 *
 * Contact info is private: it's kept only in the FEEDBACK storage, under
 * "contact:issue-<number>", for Evan to read in Cloudflare. No address of this
 * Worker returns it, and the issue only says that it was left.
 *
 * Settings (Cloudflare → this Worker → Settings):
 *   GITHUB_TOKEN  Secret. Fine-grained token, repository ride-studio only,
 *                 permission Issues: Read and write. Nothing else.
 *   FEEDBACK      KV namespace binding (screenshots, contact info and rate limits).
 *
 * Limits, so a public button can't be used to flood the repo:
 *   5 sends per hour per connection, 60 per day in total, text up to 5000
 *   characters, one picture up to 4 MB; screenshots and contact info
 *   kept 180 days.
 */

const REPO = "ProfB-1111/ride-studio";
const KINDS = {
  bug: { label: "bug", title: "Not working", head: "What happened" },
  idea: { label: "enhancement", title: "Idea", head: "The idea" },
  setup: { label: "question", title: "Setup help", head: "Where I'm stuck" },
};
const PER_HOUR = 5, PER_DAY = 60, MAX_TEXT = 5000, MAX_IMG = 4 * 1024 * 1024, IMG_DAYS = 180, MAX_CONTACT = 200, CONTACT_DAYS = 180;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors(request) });
    try {
      if (request.method === "GET" && url.pathname === "/") return json(request, { ok: true, what: "Ride Studio feedback" });
      const img = /^\/img\/([a-f0-9-]{36})\.(png|jpg)$/.exec(url.pathname);
      if (request.method === "GET" && img) {
        const data = await env.FEEDBACK.get(`img:${img[1]}`, "arrayBuffer");
        if (!data) return new Response("Not found", { status: 404 });
        return new Response(data, { headers: { "Content-Type": img[2] === "png" ? "image/png" : "image/jpeg", "Cache-Control": "public, max-age=86400" } });
      }
      if (request.method === "POST" && url.pathname === "/feedback") return json(request, await send(request, env));
      return json(request, { error: "Not found" }, 404);
    } catch (e) {
      return json(request, { error: e.message || "Something went wrong" }, e.status || 500);
    }
  },
};

async function send(request, env) {
  if (!env.GITHUB_TOKEN || !env.FEEDBACK) throw err(503, "Feedback isn't set up yet");
  const origin = request.headers.get("Origin") || "";
  if (!/^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin) && !/^http:\/\/localhost(:\d+)?$/.test(origin)) throw err(403, "Feedback only comes from Ride Studio pages");

  const raw = await request.text();
  if (raw.length > MAX_IMG * 1.4 + 20000) throw err(413, "Too big: try a smaller picture");
  let b;
  try { b = JSON.parse(raw); } catch (e) { throw err(400, "Not feedback"); }
  const kind = KINDS[b.kind] ? b.kind : "bug";
  const text = String(b.text || "").trim().replace(/@(?=[A-Za-z0-9])/g, "@\u200b"); // no @mentions from the public
  if (text.length < 3) throw err(400, "Write a few words first");
  if (text.length > MAX_TEXT) throw err(400, `Please keep it under ${MAX_TEXT} characters`);

  const contact = String(b.contact || "").replace(/\s+/g, " ").trim();
  if (contact.length > MAX_CONTACT) throw err(400, `Please keep the contact info under ${MAX_CONTACT} characters`);

  // Rate limits (KV is eventually consistent: these are soft, which is fine).
  const ip = request.headers.get("CF-Connecting-IP") || "?";
  const hour = new Date().toISOString().slice(0, 13), day = hour.slice(0, 10);
  const hk = `rl:${await hash(ip)}:${hour}`, dk = `rl:all:${day}`;
  const [h, d] = await Promise.all([env.FEEDBACK.get(hk), env.FEEDBACK.get(dk)]);
  if (Number(h) >= PER_HOUR) throw err(429, "That's a lot of feedback in an hour: try again later");
  if (Number(d) >= PER_DAY) throw err(429, "Feedback is full for today: try again tomorrow, or use the GitHub form");
  await Promise.all([
    env.FEEDBACK.put(hk, String(Number(h) + 1), { expirationTtl: 7200 }),
    env.FEEDBACK.put(dk, String(Number(d) + 1), { expirationTtl: 172800 }),
  ]);

  // Screenshot: stored here, linked from the issue.
  let picture = "";
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image || ""));
  if (m) {
    const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
    if (bytes.length > MAX_IMG) throw err(413, "The picture is over 4 MB: try a smaller one");
    const id = crypto.randomUUID(), ext = m[1] === "png" ? "png" : "jpg";
    await env.FEEDBACK.put(`img:${id}`, bytes, { expirationTtl: IMG_DAYS * 86400 });
    picture = `${new URL(request.url).origin}/img/${id}.${ext}`;
  }

  const k = KINDS[kind];
  const clean = (s, n = 200) => String(s ?? "").replace(/[\r\n]+/g, " ").slice(0, n);
  const details = Object.entries(b.details || {}).slice(0, 12).map(([key, v]) => `- ${clean(key, 40)}: ${clean(v)}`).join("\n");
  const first = text.split("\n")[0].replace(/\s+/g, " ");
  const title = `${k.title}: ${first.length > 70 ? first.slice(0, 67) + "…" : first}`;
  const body = [
    `### ${k.head}\n\n${text}`,
    picture ? `### Screenshot\n\n![screenshot](${picture})` : "",
    `### Details\n\n- Ride Studio: ${clean(b.version, 20) || "?"}\n- Page: ${clean(b.page, 60) || "?"}${details ? "\n" + details : ""}${contact ? "\n- Contact info: left privately for Evan" : ""}`,
    "_Sent from the Feedback button in Ride Studio._",
  ].filter(Boolean).join("\n\n");

  const res = await fetch(`https://api.github.com/repos/${REPO}/issues`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "ride-studio-feedback", "Content-Type": "application/json" },
    body: JSON.stringify({ title, body, labels: [k.label] }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw err(502, res.status === 401 || res.status === 403 ? "Feedback can't reach GitHub right now (token)" : `GitHub said ${res.status}`);
  // The issue exists now: a storage hiccup mustn't look like "not sent" (it
  // would be sent twice), so the form is told whether the contact was kept.
  let contactSaved = false;
  if (contact) {
    try {
      await env.FEEDBACK.put(`contact:issue-${out.number}`, contact, { expirationTtl: CONTACT_DAYS * 86400 });
      contactSaved = true;
    } catch (e) { console.error("contact info not saved for issue", out.number); }
  }
  return { number: out.number, url: out.html_url, contactSaved };
}

async function hash(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function err(status, message) { const e = new Error(message); e.status = status; return e; }
function cors(request) {
  return { "Access-Control-Allow-Origin": request.headers.get("Origin") || "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" };
}
function json(request, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(request) } });
}
