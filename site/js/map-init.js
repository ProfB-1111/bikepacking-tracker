/**
 * map-init.js
 *
 * Loads the list of rides, picks one (?ride=<id>, else the live ride, else
 * the next planned one, else the most recent), and draws its routes and
 * GPS track. Live rides refresh every few minutes.
 *
 * Rides come from the backend Worker (data/trips.json → "feedProxy"). If
 * that isn't set yet, the old static trips in data/trips.json are shown.
 *
 * Shared state lives on window.tracker for day-view.js, zoom-controls.js
 * and photos.js.
 */

window.tracker = {
  config: null,
  rides: [],            // ride summaries for the picker
  ride: null,           // the ride being shown (normalised, see loadRide)
  map: null,
  routeData: null,      // GeoJSON of all visible routes (for bounds)
  trackData: null,      // GeoJSON of GPS pings, each with properties.tz
  routePolylines: [],
  trackPolylines: [],
  dayPolylines: [],
  latestMarker: null,
};

const DATA_BASE_PATH = "../data";

// Live rides: the page checks for a new position once per GPS interval
// (set per ride on the admin page), timed from the last ping, plus a
// little grace for the satellite message to reach Garmin.
const DEFAULT_INTERVAL_MIN = 10;
const GRACE_MS = 2 * 60 * 1000;
const PAUSED_CHECK_MS = 30 * 60 * 1000; // after "tracking turned off"

// Gaps longer than this split the track into separate segments. The main
// split signal is Garmin's "Tracking turned off from device." event; the
// time gap catches breaks without one (dead battery, no sky view).
function gapThresholdMinutes() {
  return Math.max(75, 4 * (window.tracker.ride?.intervalMin || DEFAULT_INTERVAL_MIN));
}

const ROUTE_STYLE = {
  main: { strokeColor: "#3b82c4", strokeOpacity: 0.9, strokeWeight: 4, zIndex: 2 },
  alt: { strokeColor: "#9cc3e6", strokeOpacity: 0.85, strokeWeight: 3, zIndex: 1 },
};

async function loadJSON(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    let msg = `${res.status}`;
    try { msg = (await res.json()).error || msg; } catch (e) { /* not JSON */ }
    throw new Error(`Couldn't load data (${msg})`);
  }
  return res.json();
}

function setStatus(text, live) {
  const el = document.getElementById("status-line");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("live", !!live);
}

function apiBase() {
  return (window.tracker.config?.feedProxy || "").replace(/\/$/, "");
}

// ---------- rides ----------

async function loadRideList(config) {
  const api = apiBase();
  if (api) {
    const list = await loadJSON(`${api}/rides`);
    return list.map((r) => ({ ...r, source: "api", status: statusOf(r) }));
  }
  // Legacy static trips (before the backend is deployed).
  return (config.trips || []).map((t) => ({
    id: t.id,
    name: t.name,
    startUtc: new Date(t.start).toISOString(),
    endUtc: t.end ? new Date(t.end).toISOString() : null,
    archived: true,
    status: "archived",
    source: "legacy",
    legacy: t,
  }));
}

function statusOf(r) {
  if (r.archived) return "archived";
  if (r.startUtc && Date.parse(r.startUtc) <= Date.now()) return "live";
  return "planned";
}

function pickRide(rides) {
  const params = new URLSearchParams(location.search);
  const wanted = params.get("ride") || params.get("trip");
  const byId = rides.find((r) => r.id === wanted);
  if (byId) return byId;
  const live = rides.find((r) => r.status === "live");
  if (live) return live;
  const planned = rides
    .filter((r) => r.status === "planned")
    .sort((a, b) => String(a.startUtc).localeCompare(String(b.startUtc)))[0];
  if (planned) return planned;
  return rides.slice().sort((a, b) => String(b.startUtc).localeCompare(String(a.startUtc)))[0] || null;
}

// Returns { ...summary, photosFolderId, note, routes: [{name, role, data}], track }
async function loadRide(summary) {
  if (summary.source === "legacy") {
    const t = summary.legacy;
    const [route, track] = await Promise.all([
      t.route?.file ? loadJSON(`${DATA_BASE_PATH}/${t.route.file}`) : emptyCollection(),
      t.track?.file ? loadJSON(`${DATA_BASE_PATH}/${t.track.file}`) : emptyCollection(),
    ]);
    return {
      ...summary,
      note: t.note || "",
      photosFolderId: t.photosFolderId || null,
      legacyDefaultPhotos: true,
      routes: [{ name: t.name, role: "main", data: route }],
      track,
    };
  }

  const api = apiBase();
  const ride = await loadJSON(`${api}/rides/${encodeURIComponent(summary.id)}`);
  const visible = (ride.routes || []).filter((r) => r.visible !== false);
  const [routes, track] = await Promise.all([
    Promise.all(
      visible.map(async (r) => ({
        name: r.name,
        role: r.role,
        data: await loadJSON(`${api}/rides/${ride.id}/routes/${r.id}?v=${r.version || ride.version}`).catch((e) => {
          console.error(e);
          return emptyCollection();
        }),
      })),
    ),
    ride.status === "planned" ? emptyCollection() : loadJSON(`${api}/rides/${ride.id}/track`),
  ]);
  return { ...summary, ...ride, source: "api", routes, track };
}

function emptyCollection() {
  return { type: "FeatureCollection", features: [] };
}

// Timezone from each ping's own position (handles crossings and DST).
function addTimezones(track) {
  track.features.forEach((f) => {
    const [lon, lat] = f.geometry.coordinates;
    f.properties.tz = Geo.tzAt(lon, lat);
  });
  return track;
}

// Timezone at the start of the main route; used before any ping exists.
function routeTimezone(ride) {
  const main = ride.routes.find((r) => r.role === "main") || ride.routes[0];
  const line = main?.data.features.find((f) => f.geometry.type !== "Point");
  if (!line) return Intl.DateTimeFormat().resolvedOptions().timeZone;
  let c = line.geometry.coordinates;
  while (typeof c[0] !== "number") c = c[0];
  return Geo.tzAt(c[0], c[1]);
}

// ---------- drawing ----------

function renderRoutes(map, routes) {
  const lines = [];
  routes.forEach((r) => {
    const style = ROUTE_STYLE[r.role === "main" ? "main" : "alt"];
    r.data.features.forEach((f) => {
      const { type, coordinates } = f.geometry;
      const paths = type === "LineString" ? [coordinates] : type === "MultiLineString" ? coordinates : [];
      paths.forEach((p) => {
        const line = new google.maps.Polyline({ path: p.map((c) => ({ lat: c[1], lng: c[0] })), ...style });
        line.setMap(map);
        lines.push(line);
      });
    });
  });
  return lines;
}

function sortedTrackFeatures(features) {
  return features
    .slice()
    .sort((a, b) => a.properties.timestamp.localeCompare(b.properties.timestamp));
}

function featuresToPath(features) {
  return features.map((f) => ({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }));
}

function isTrackingOffEvent(feature) {
  const event = feature?.properties?.event;
  return typeof event === "string" && /turned off/i.test(event);
}

// Splits sorted pings into segments at long gaps or "tracking off" events,
// so separate rides aren't joined by a straight line.
function splitIntoTrackSegments(sortedFeatures) {
  const segments = [];
  let current = [];
  sortedFeatures.forEach((f, i) => {
    if (i > 0) {
      const prev = sortedFeatures[i - 1];
      const gapMinutes = (Date.parse(f.properties.timestamp) - Date.parse(prev.properties.timestamp)) / 60000;
      if (gapMinutes > gapThresholdMinutes() || isTrackingOffEvent(prev)) {
        segments.push(current);
        current = [];
      }
    }
    current.push(f);
  });
  if (current.length) segments.push(current);
  return segments;
}

function renderTrack(map, trackData) {
  window.tracker.trackPolylines.forEach((l) => l.setMap(null));
  if (window.tracker.latestMarker) window.tracker.latestMarker.setMap(null);

  const sorted = sortedTrackFeatures(trackData.features);
  window.tracker.trackPolylines = splitIntoTrackSegments(sorted).map((seg) => {
    const line = new google.maps.Polyline({
      path: featuresToPath(seg),
      strokeColor: "#6b7478",
      strokeOpacity: 0.9,
      strokeWeight: 3,
      zIndex: 3,
    });
    line.setMap(map);
    return line;
  });

  const last = sorted[sorted.length - 1];
  window.tracker.latestMarker = last
    ? new google.maps.Marker({
        position: { lat: last.geometry.coordinates[1], lng: last.geometry.coordinates[0] },
        map,
        title: `Last ping ${Geo.dateKey(Date.parse(last.properties.timestamp), last.properties.tz)} ${Geo.clock(Date.parse(last.properties.timestamp), last.properties.tz)}`,
        zIndex: 10,
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: "#c76b3e", fillOpacity: 1, strokeColor: "#ffffff", strokeWeight: 2 },
      })
    : null;
}

// fitBounds() on a single point zooms to building level; clamp it.
function fitBoundsClamped(map, bounds, maxZoom) {
  const listener = google.maps.event.addListenerOnce(map, "bounds_changed", () => {
    if (map.getZoom() > maxZoom) map.setZoom(maxZoom);
  });
  map.fitBounds(bounds);
  return listener;
}

function boundsFromRouteAndTrack(routeData, trackData) {
  const bounds = new google.maps.LatLngBounds();
  let hasPoints = false;
  const extend = (c) => {
    if (typeof c[0] === "number") {
      bounds.extend({ lat: c[1], lng: c[0] });
      hasPoints = true;
    } else c.forEach(extend);
  };
  (routeData?.features || []).forEach((f) => extend(f.geometry.coordinates));
  (trackData?.features || []).forEach((f) => extend(f.geometry.coordinates));
  return { bounds, hasPoints };
}

function fitToAllData(map, routeData, trackData) {
  const { bounds, hasPoints } = boundsFromRouteAndTrack(routeData, trackData);
  if (hasPoints) fitBoundsClamped(map, bounds, 15);
}

// ---------- status + picker ----------

function statusText(ride, trackData) {
  if (ride.status === "planned") {
    if (!ride.startUtc) return "Planned";
    const tz = routeTimezone(ride);
    const d = new Date(ride.startUtc);
    const label = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(d);
    return `Starts ${label}`;
  }
  const n = trackData.features.length;
  if (ride.status === "archived") return n ? `${n} GPS points` : "No GPS points";
  if (!n) return "Live · waiting for the first ping";

  const last = sortedTrackFeatures(trackData.features).at(-1);
  const t = Date.parse(last.properties.timestamp);
  const minutes = Math.round((Date.now() - t) / 60000);
  const age = minutes < 60 ? `${minutes} min` : minutes < 2880 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} days`;
  const off = isTrackingOffEvent(last) ? " · tracking paused" : "";
  return `Live · last ping ${age} ago${off}`;
}

function renderRidePicker(rides, current) {
  const select = document.getElementById("ride-select");
  if (!select) return;
  const tag = { live: " (live)", planned: " (upcoming)", archived: "" };
  select.innerHTML = "";
  rides
    .slice()
    .sort((a, b) => String(b.startUtc).localeCompare(String(a.startUtc)))
    .forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r.id;
      opt.textContent = r.name + tag[r.status];
      opt.selected = r.id === current.id;
      select.appendChild(opt);
    });
  select.disabled = rides.length < 2;
  select.onchange = () => {
    const params = new URLSearchParams(location.search);
    params.delete("trip");
    params.set("ride", select.value);
    location.search = params.toString();
  };
  document.title = `${current.name} · Ride Tracker`;
}

// ---------- boot ----------

async function initMap() {
  const map = new google.maps.Map(document.getElementById("map"), {
    center: { lat: 43, lng: -115 },
    zoom: 5,
    mapTypeId: "terrain",
    clickableIcons: true, // hotels, shops etc. open Google's info card
    fullscreenControl: true,
    streetViewControl: false,
    gestureHandling: "greedy", // one-finger panning on phones
  });
  window.tracker.map = map;
  setStatus("Loading ride…");

  try {
    const config = await loadJSON(`${DATA_BASE_PATH}/trips.json`);
    window.tracker.config = config;
    const rides = await loadRideList(config);
    window.tracker.rides = rides;
    const summary = pickRide(rides);
    if (!summary) {
      setStatus("No rides yet");
      return;
    }
    renderRidePicker(rides, summary);

    const ride = await loadRide(summary);
    window.tracker.ride = ride;
    document.getElementById("ride-note").textContent = ride.note || "";

    const trackData = addTimezones(ride.track);
    window.tracker.trackData = trackData;
    window.tracker.routeData = { type: "FeatureCollection", features: ride.routes.flatMap((r) => r.data.features) };
    window.tracker.routePolylines = renderRoutes(map, ride.routes);
    renderTrack(map, trackData);
    fitToAllData(map, window.tracker.routeData, trackData);
    setStatus(statusText(ride, trackData), ride.status === "live");

    document.dispatchEvent(new CustomEvent("tracker:data-loaded"));
    if (ride.status === "live") startLiveUpdates();
  } catch (err) {
    console.error(err);
    setStatus(err.message || "Error loading ride");
  }
}

// ---------- live updates, timed to the GPS interval ----------

const live = { timer: null, expected: 0, due: 0, checking: false, pending: false };

function lastPing() {
  return sortedTrackFeatures(window.tracker.trackData.features).at(-1) || null;
}

function startLiveUpdates() {
  scheduleNextCheck();
  setInterval(renderCountdown, 1000);
  // A hidden tab skips its check and catches up the moment it's viewed again.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && live.pending) runCheck();
  });
}

function scheduleNextCheck() {
  clearTimeout(live.timer);
  const now = Date.now();
  const iv = (window.tracker.ride.intervalMin || DEFAULT_INTERVAL_MIN) * 60000;
  const last = lastPing();
  if (last && isTrackingOffEvent(last)) {
    live.expected = 0;
    live.due = now + PAUSED_CHECK_MS;
  } else {
    // Next ping = last ping + interval; skip slots that have already passed.
    let expected = last ? Date.parse(last.properties.timestamp) + iv : now + iv;
    while (expected + GRACE_MS <= now + 5000) expected += iv;
    live.expected = expected;
    live.due = expected + GRACE_MS;
  }
  live.timer = setTimeout(runCheck, live.due - now);
  renderCountdown();
}

async function runCheck() {
  if (document.hidden) {
    live.pending = true;
    return;
  }
  live.pending = false;
  live.checking = true;
  renderCountdown();
  await refreshLive();
  live.checking = false;
  scheduleNextCheck();
}

async function refreshLive() {
  const { ride, map } = window.tracker;
  try {
    const track = addTimezones(await loadJSON(`${apiBase()}/rides/${ride.id}/track`));
    if (track.features.length !== window.tracker.trackData.features.length) {
      window.tracker.trackData = track;
      renderTrack(map, track);
      document.dispatchEvent(new CustomEvent("tracker:track-updated"));
    }
  } catch (err) {
    console.error(err);
  }
  setStatus(statusText(ride, window.tracker.trackData), true);
}

function mmss(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function renderCountdown() {
  const el = document.getElementById("next-update");
  if (!el) return;
  el.hidden = false;
  const now = Date.now();
  if (live.checking) el.textContent = "Checking for an update…";
  else if (!live.expected) el.textContent = `Tracking paused · next check ${mmss(live.due - now)}`;
  else if (now < live.expected) el.textContent = `Next update ~${mmss(live.expected - now)}`;
  else el.textContent = "Update due · checking shortly";
  // Keep "last ping N min ago" current without any network request.
  if (now % 30000 < 1000) setStatus(statusText(window.tracker.ride, window.tracker.trackData), true);
}

// Exposed globally for the Google Maps API callback in index.html
window.initMap = initMap;
