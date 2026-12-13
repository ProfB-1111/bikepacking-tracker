/**
 * bikepacking-feed — Cloudflare Worker
 *
 * Read-only proxy between the tracker website and Garmin / Google.
 * Browsers can't fetch Garmin's MapShare feed directly (no CORS header),
 * so the site asks this Worker instead. Nothing is stored here: Garmin
 * keeps the full ping history, and every request asks Garmin for the
 * whole date range again (cached for a few minutes).
 *
 * Endpoints (GET only):
 *   /track?d1=2026-07-04T00:00Z[&d2=2026-08-16T00:00Z]
 *       All inReach events in [d1, d2) as GeoJSON Point features.
 *       d2 defaults to "now". Long ranges are split into 7-day requests.
 *   /route?mid=<Google My Maps map id>
 *       The My Maps layer as GeoJSON (LineString / Point features).
 *
 * Deploy: Cloudflare dashboard → Workers & Pages → Create → Worker →
 * paste this file → Deploy. No settings or secrets needed.
 */

// Only this MapShare page can be read through the proxy.
const MAPSHARE_ID = "EBsMap";

const LIVE_CACHE_SECONDS = 300;      // range still open (trip in progress)
const ARCHIVE_CACHE_SECONDS = 86400; // range fully in the past
const CHUNK_DAYS = 7;
const MAX_RANGE_DAYS = 120;

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders() });
    if (request.method !== "GET") return json({ error: "GET only" }, 405);

    const url = new URL(request.url);
    try {
      if (url.pathname === "/track") return await cached(request, ctx, () => handleTrack(url));
      if (url.pathname === "/route") return await cached(request, ctx, () => handleRoute(url));
      return json({ error: "Use /track or /route" }, 404);
    } catch (err) {
      return json({ error: String(err.message || err) }, err.status || 502);
    }
  },
};

// ---------- handlers ----------

async function handleTrack(url) {
  const d1 = parseDate(url.searchParams.get("d1"), "d1");
  const d2 = url.searchParams.get("d2") ? parseDate(url.searchParams.get("d2"), "d2") : new Date();
  if (d2 <= d1) throw httpError(400, "d2 must be after d1");
  if ((d2 - d1) / 86400000 > MAX_RANGE_DAYS) throw httpError(400, `Range over ${MAX_RANGE_DAYS} days`);

  const chunks = [];
  for (let start = d1.getTime(); start < d2.getTime(); start += CHUNK_DAYS * 86400000) {
    chunks.push([new Date(start), new Date(Math.min(start + CHUNK_DAYS * 86400000, d2.getTime()))]);
  }

  const results = await Promise.all(chunks.map(([a, b]) => fetchGarmin(a, b)));

  const seen = new Set();
  const features = [];
  for (const kml of results) {
    for (const f of parseGarminKml(kml)) {
      const key = f.properties.id || f.properties.timestamp;
      if (seen.has(key)) continue;
      seen.add(key);
      features.push(f);
    }
  }
  features.sort((a, b) => a.properties.timestamp.localeCompare(b.properties.timestamp));

  const isClosed = d2.getTime() < Date.now() - 3600000;
  return {
    body: {
      type: "FeatureCollection",
      features,
      meta: { source: "garmin", d1: d1.toISOString(), d2: d2.toISOString(), fetched: new Date().toISOString() },
    },
    maxAge: isClosed ? ARCHIVE_CACHE_SECONDS : LIVE_CACHE_SECONDS,
  };
}

async function handleRoute(url) {
  const mid = url.searchParams.get("mid") || "";
  if (!/^[A-Za-z0-9_-]{10,80}$/.test(mid)) throw httpError(400, "Bad mid");
  const res = await fetch(`https://www.google.com/maps/d/kml?mid=${mid}&forcekml=1`, {
    headers: { "User-Agent": "bikepacking-feed" },
  });
  if (!res.ok) throw httpError(502, `My Maps returned ${res.status}`);
  const features = parseRouteKml(await res.text());
  if (!features.length) throw httpError(502, "My Maps KML had no features (is the map public?)");
  return { body: { type: "FeatureCollection", features }, maxAge: 3600 };
}

// ---------- Garmin ----------

function garminDate(d) {
  return d.toISOString().slice(0, 16) + "z"; // 2026-07-04T00:00z
}

async function fetchGarmin(d1, d2) {
  const u = `https://share.garmin.com/Feed/Share/${MAPSHARE_ID}?d1=${garminDate(d1)}&d2=${garminDate(d2)}`;
  const res = await fetch(u, { headers: { "User-Agent": "bikepacking-feed" } });
  if (!res.ok) throw httpError(502, `Garmin returned ${res.status}`);
  return res.text();
}

// Garmin field name → output property name. Everything else is dropped
// (name, IMEI, etc. stay private).
const GARMIN_FIELDS = {
  Id: "id",
  Event: "event",
  Text: "text",
  Elevation: "elevation",
  Velocity: "velocity",
  Course: "course",
  "Valid GPS Fix": "validFix",
  "Device Type": "device",
};

const NUMERIC_FIELDS = new Set(["elevation", "velocity", "course"]); // metres, km/h, degrees

export function parseGarminKml(kml) {
  const out = [];
  for (const pm of blocks(kml, "Placemark")) {
    const when = inner(pm, "when");
    const coords = inner(inner(pm, "Point") || "", "coordinates");
    if (!when || !coords) continue;
    const [lon, lat] = coords.trim().split(",").map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const props = { timestamp: normalizeTimestamp(when.trim()) };
    const re = /<Data\s+name="([^"]+)"\s*>\s*<value>([\s\S]*?)<\/value>/g;
    let m;
    while ((m = re.exec(pm))) {
      const key = GARMIN_FIELDS[m[1]];
      const value = decodeXml(m[2]).trim();
      if (!key || !value) continue;
      // "1523.91 m from MSL" → 1523.91, "21.9 km/h" → 21.9, "292.50 ° True" → 292.5
      props[key] = NUMERIC_FIELDS.has(key) ? parseFloat(value) : value;
    }
    out.push({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: [lon, lat] } });
  }
  return out;
}

// ---------- My Maps ----------

export function parseRouteKml(kml) {
  const out = [];
  for (const pm of blocks(kml, "Placemark")) {
    const name = decodeXml(inner(pm, "name") || "").trim() || null;
    const lines = blocks(pm, "LineString").map((ls) => coordList(inner(ls, "coordinates")));
    const points = blocks(pm, "Point").map((p) => coordList(inner(p, "coordinates"))[0]);
    for (const line of lines) {
      if (line.length > 1) out.push(feature(name, { type: "LineString", coordinates: line }));
    }
    for (const pt of points) {
      if (pt) out.push(feature(name, { type: "Point", coordinates: pt }));
    }
  }
  return out;
}

function feature(name, geometry) {
  return { type: "Feature", properties: { name }, geometry };
}

function coordList(text) {
  return (text || "")
    .trim()
    .split(/\s+/)
    .map((c) => c.split(",").slice(0, 2).map(Number))
    .filter((c) => c.length === 2 && c.every(Number.isFinite));
}

// ---------- tiny XML helpers (Workers have no DOMParser) ----------

function blocks(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g");
  const found = [];
  let m;
  while ((m = re.exec(xml))) found.push(m[1]);
  return found;
}

function inner(xml, tag) {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? m[1] : null;
}

function decodeXml(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

function normalizeTimestamp(t) {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? t : d.toISOString().replace(".000Z", "Z");
}

// ---------- plumbing ----------

function parseDate(value, name) {
  if (!value) throw httpError(400, `${name} is required`);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw httpError(400, `${name} is not a valid date`);
  return d;
}

async function cached(request, ctx, produce) {
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const { body, maxAge } = await produce();
  const res = json(body, 200, { "Cache-Control": `public, max-age=${maxAge}` });
  ctx.waitUntil(cache.put(request, res.clone()));
  return res;
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
  };
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(), ...extra },
  });
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
