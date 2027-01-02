// Mock Ride Studio Worker: runs worker/worker.js in Node with an in-memory KV
// and fake Garmin/SPOT/etc. Listens on 127.0.0.1:8787 (PORT to change).
//
//   node mock/server.mjs
//
// Test controls (not part of the real Worker):
//   POST /__mock/reset   {env?, clock?}   empty KV + cache, fresh pings; env overrides the Worker settings, clock (ms) moves its clock
//   POST /__mock/deploy  the worker.js now on disk, storage kept (like an update)
//   PUT  /__mock/pings   [{t, lon, lat, ele?}]   positions Garmin/SPOT will report
//   POST /__mock/lag     {on}   list() keeps answering as it was now, as Cloudflare can for a minute
//   GET  /__mock/kv      everything in KV
//   GET  /__mock/meta    the metadata of everything in KV
//   GET  /__mock/calls   outside calls the Worker made
//   POST /__mock/cron    run the Worker's scheduled() handler
import http from "node:http";
import { MemoryKV, MemoryCache } from "./kv.mjs";
import { fakeFetch, state, resetUpstreams } from "./upstreams.mjs";

export const ADMIN_PASSWORD = "test-admin-pw"; // fake, only for this mock

const kv = new MemoryKV();
const cache = new MemoryCache();
globalThis.caches = { default: cache, open: async () => cache };
globalThis.fetch = fakeFetch;

import path from "node:path";
import { pathToFileURL } from "node:url";
// WORKER_REPO: another checkout for the Worker alone, e.g. new pages on last release's Worker.
const from = process.env.WORKER_REPO || process.env.RS_REPO;
const repo = from ? path.resolve(from) : new URL("../..", import.meta.url).pathname;
const fresh = async () => (await import(`${pathToFileURL(path.join(repo, "worker/worker.js")).href}?${++starts}`)).default;
let starts = 0;
let worker = await fresh();
// The Worker's clock can be put forward (POST /__mock/later {seconds}).
let ahead = 0;
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + ahead); }
  static now() { return RealDate.now() + ahead; }
};

const baseEnv = () => ({ RIDES: kv, ADMIN_PASSWORD, MAPSHARE_ID: "testrider", GOOGLE_MAPS_KEY: "", GOOGLE_DRIVE_KEY: "" });
let env = baseEnv();

function ctx() {
  const pending = [];
  return { waitUntil: (p) => pending.push(Promise.resolve(p).catch(() => {})), passThroughOnException() {}, pending };
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};

async function control(req, res, path, body) {
  if (path === "/__mock/reset" && req.method === "POST") {
    const extra = body.length ? JSON.parse(body) : {};
    kv.clear(); cache.clear(); resetUpstreams();
    ahead = extra.clock || 0;
    worker = await fresh(); // like a restart: nothing left in its memory
    env = { ...baseEnv(), ...(extra.env || {}) };
    for (const k of Object.keys(env)) if (env[k] === null) delete env[k];
    return send(res, 200, { ok: true });
  }
  if (path === "/__mock/deploy" && req.method === "POST") { worker = await fresh(); return send(res, 200, { ok: true }); }
  if (path === "/__mock/pings" && req.method === "PUT") { state.pings = JSON.parse(body); cache.clear(); return send(res, 200, { ok: true, count: state.pings.length }); }
  if (path === "/__mock/lag" && req.method === "POST") { kv.lag(JSON.parse(body).on); return send(res, 200, { ok: true }); }
  if (path === "/__mock/later" && req.method === "POST") { ahead += JSON.parse(body).seconds * 1000; return send(res, 200, { ok: true }); }
  if (path === "/__mock/kv") return send(res, 200, kv.dump());
  if (path === "/__mock/meta") return send(res, 200, kv.meta());
  if (path === "/__mock/calls") return send(res, 200, state.calls);
  if (path === "/__mock/cron" && req.method === "POST") {
    const c = ctx();
    await worker.scheduled({ cron: "0 * * * *", scheduledTime: Date.now() }, env, c);
    await Promise.all(c.pending);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: "unknown mock control" });
}

const server = http.createServer(async (req, res) => {
  try {
    const body = await readBody(req);
    const path = req.url.split("?")[0];
    if (path.startsWith("/__mock/")) return await control(req, res, path, body);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
    const request = new Request(`https://mock-worker.test${req.url}`, {
      method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
    });
    const c = ctx();
    const out = await worker.fetch(request, env, c);
    const buf = Buffer.from(await out.arrayBuffer());
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(req.method === "HEAD" ? undefined : buf);
    await Promise.all(c.pending); // like Cloudflare: finish waitUntil work after answering
  } catch (e) {
    console.error(e);
    send(res, 500, { error: `mock: ${e.message}` });
  }
});

const PORT = Number(process.env.PORT || 8787);
server.listen(PORT, "127.0.0.1", () => console.log(`mock Worker on http://127.0.0.1:${PORT}`));
