/**
 * map-init.js
 *
 * Reads data/trips.json, picks a trip (?trip=<id> or the default), loads
 * its planned route and GPS track, and renders them on the map. Exposes
 * shared state on window.tracker so day-view.js, zoom-controls.js, and
 * photos.js can build on top of it.
 *
 * A trip's route/track each come from one of:
 *   { "file": "trips/<id>/track.geojson" }   static archive in /data
 *   { "live": true }                         track via the feed proxy
 *   { "myMapsId": "<mid>" }                  route via the feed proxy
 * The feed proxy (worker/worker.js) asks Garmin for the whole trip's
 * history on every page load, so no ping is ever missed.
 */

window.tracker = {
  config: null,         // parsed data/trips.json
  trip: null,           // the trip being shown
  map: null,
  routeData: null,      // raw GeoJSON for the planned route
  trackData: null,      // raw GeoJSON for the full track log
  routePolylines: [],   // rendered route Polyline objects
  trackPolylines: [],   // full-trip track Polylines (gray), one per segment
  dayPolylines: [],     // highlighted single-day segment Polylines (green), one per segment
  latestMarker: null,   // marker at the most recent track point
};

const DATA_BASE_PATH = "../data"; // adjust if index.html moves relative to /data

// Gaps longer than this split the track into separate segments instead of
// drawing a connecting line through them. The primary split signal is
// Garmin's "Tracking turned off from device." event (see
// splitIntoTrackSegments); this time gap catches breaks with no clean
// "off" event, e.g. a dead battery or a long stretch without sky view.
const TRACK_GAP_THRESHOLD_MINUTES = 75;

async function loadJSON(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Failed to load ${path}: ${res.status}`);
  }
  return res.json();
}

function setStatus(text) {
  const el = document.getElementById("status-line");
  if (el) el.textContent = text;
}

function renderRoute(map, geojson) {
  const polylines = [];

  geojson.features.forEach((feature) => {
    const { type, coordinates } = feature.geometry;

    const toLatLng = (pair) => ({ lat: pair[1], lng: pair[0] });

    if (type === "LineString") {
      const path = coordinates.map(toLatLng);
      const line = new google.maps.Polyline({
        path,
        strokeColor: "#3b82c4",
        strokeOpacity: 0.9,
        strokeWeight: 3,
      });
      line.setMap(map);
      polylines.push(line);
    } else if (type === "MultiLineString") {
      coordinates.forEach((lineCoords) => {
        const path = lineCoords.map(toLatLng);
        const line = new google.maps.Polyline({
          path,
          strokeColor: "#3b82c4",
          strokeOpacity: 0.9,
          strokeWeight: 3,
        });
        line.setMap(map);
        polylines.push(line);
      });
    }
    // Point-type route features (e.g. waypoints) could be added here
    // as markers later if useful.
  });

  return polylines;
}

function sortedTrackFeatures(features) {
  return features
    .slice()
    .sort((a, b) => a.properties.timestamp.localeCompare(b.properties.timestamp));
}

function featuresToPath(features) {
  return features.map((f) => ({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }));
}

// The Garmin feed's ExtendedData "Event" field, e.g. "Tracking message
// received." vs "Tracking turned off from device.".
function isTrackingOffEvent(feature) {
  const event = feature?.properties?.event;
  return typeof event === "string" && /turned off/i.test(event);
}

// Splits chronologically-sorted features into separate segments wherever
// either (a) the time gap between consecutive points exceeds
// TRACK_GAP_THRESHOLD_MINUTES, or (b) the earlier point's Event field
// says tracking was turned off - so unrelated rides don't get a straight
// line drawn between them. The gap heuristic alone would miss a quick
// off/on cycle shorter than the threshold; the Event field alone would
// miss a gap with no clean "off" (dead battery, dead zone) - using both
// covers each other's blind spot.
function splitIntoTrackSegments(sortedFeatures) {
  const segments = [];
  let current = [];

  sortedFeatures.forEach((f, i) => {
    if (i > 0) {
      const prev = sortedFeatures[i - 1];
      const prevMs = new Date(prev.properties.timestamp).getTime();
      const thisMs = new Date(f.properties.timestamp).getTime();
      const gapMinutes = (thisMs - prevMs) / 60000;
      if (gapMinutes > TRACK_GAP_THRESHOLD_MINUTES || isTrackingOffEvent(prev)) {
        segments.push(current);
        current = [];
      }
    }
    current.push(f);
  });

  if (current.length) segments.push(current);
  return segments;
}

function renderFullTrack(map, geojson) {
  const segments = splitIntoTrackSegments(sortedTrackFeatures(geojson.features));

  return segments.map((segmentFeatures) => {
    const polyline = new google.maps.Polyline({
      path: featuresToPath(segmentFeatures),
      strokeColor: "#6b7478", // gray - matches --track-gray
      strokeOpacity: 0.8,
      strokeWeight: 3,
    });
    polyline.setMap(map);
    return polyline;
  });
}

function renderLatestMarker(map, geojson) {
  if (!geojson.features.length) return null;

  const sorted = sortedTrackFeatures(geojson.features);
  const last = sorted[sorted.length - 1];

  return new google.maps.Marker({
    position: { lat: last.geometry.coordinates[1], lng: last.geometry.coordinates[0] },
    map,
    title: `Last update: ${last.properties.timestamp}`,
    icon: {
      path: google.maps.SymbolPath.CIRCLE,
      scale: 7,
      fillColor: "#c76b3e",
      fillOpacity: 1,
      strokeColor: "#ffffff",
      strokeWeight: 2,
    },
  });
}

// fitBounds() on a single-point (zero-area) bounds zooms all the way in
// (e.g. building-level), which looks broken for a one-point track or a
// single-day segment. Clamp to a sane max zoom after the fit resolves.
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

  const extend = (lat, lng) => {
    bounds.extend({ lat, lng });
    hasPoints = true;
  };

  (routeData?.features || []).forEach((f) => {
    const { type, coordinates } = f.geometry;
    if (type === "LineString") {
      coordinates.forEach((c) => extend(c[1], c[0]));
    } else if (type === "MultiLineString") {
      coordinates.forEach((line) => line.forEach((c) => extend(c[1], c[0])));
    } else if (type === "Point") {
      extend(coordinates[1], coordinates[0]);
    }
  });

  (trackData?.features || []).forEach((f) => {
    extend(f.geometry.coordinates[1], f.geometry.coordinates[0]);
  });

  return { bounds, hasPoints };
}

function fitToAllData(map, routeData, trackData) {
  const { bounds, hasPoints } = boundsFromRouteAndTrack(routeData, trackData);
  if (hasPoints) fitBoundsClamped(map, bounds, 15);
}

async function initMap() {
  const map = new google.maps.Map(document.getElementById("map"), {
    center: { lat: 20, lng: 0 }, // placeholder until data loads and fitBounds runs
    zoom: 2,
    mapTypeId: "terrain",
  });
  window.tracker.map = map;

  setStatus("Loading trip…");

  try {
    const config = await loadJSON(`${DATA_BASE_PATH}/trips.json`);
    const trip = pickTrip(config);
    window.tracker.config = config;
    window.tracker.trip = trip;
    renderTripPicker(config, trip);

    // Route problems shouldn't hide the track (or vice versa).
    const [routeResult, trackResult] = await Promise.allSettled([
      loadSource(trip.route, "route", config, trip),
      loadSource(trip.track, "track", config, trip),
    ]);
    if (routeResult.status === "rejected") console.error(routeResult.reason);
    if (trackResult.status === "rejected") throw trackResult.reason;

    const routeData = routeResult.status === "fulfilled" ? routeResult.value : emptyCollection();
    const trackData = trackResult.value;

    window.tracker.routeData = routeData;
    window.tracker.trackData = trackData;

    window.tracker.routePolylines = renderRoute(map, routeData);
    window.tracker.trackPolylines = renderFullTrack(map, trackData);
    window.tracker.latestMarker = renderLatestMarker(map, trackData);

    fitToAllData(map, routeData, trackData);
    setStatus(statusText(trip, trackData));

    // Let other scripts (day-view.js) know the base data is ready
    document.dispatchEvent(new CustomEvent("tracker:data-loaded"));
  } catch (err) {
    console.error(err);
    setStatus(`Error loading data — ${err.message}`);
  }
}

function emptyCollection() {
  return { type: "FeatureCollection", features: [] };
}

function pickTrip(config) {
  const requested = new URLSearchParams(location.search).get("trip");
  const trip =
    config.trips.find((t) => t.id === requested) ||
    config.trips.find((t) => t.id === config.defaultTrip) ||
    config.trips[config.trips.length - 1];
  if (!trip) throw new Error("trips.json has no trips");
  return trip;
}

// source: { file } | { live: true } | { myMapsId } — see header comment.
async function loadSource(source, kind, config, trip) {
  if (!source) return emptyCollection();
  if (source.file) return loadJSON(`${DATA_BASE_PATH}/${source.file}`);

  const proxy = (config.feedProxy || "").replace(/\/$/, "");
  if (!proxy) throw new Error("feedProxy is not set in trips.json");

  if (kind === "track" && source.live) {
    const params = new URLSearchParams({ d1: trip.start });
    if (trip.end) params.set("d2", trip.end);
    return loadJSON(`${proxy}/track?${params}`);
  }
  if (kind === "route" && source.myMapsId) {
    return loadJSON(`${proxy}/route?mid=${encodeURIComponent(source.myMapsId)}`);
  }
  throw new Error(`Unrecognised ${kind} source in trips.json`);
}

function statusText(trip, trackData) {
  const features = trackData.features;
  if (!features.length) return trip.track?.live ? "Waiting for the first ping…" : "No track points";

  const last = sortedTrackFeatures(features).at(-1);
  if (!trip.track?.live) return `${features.length} points · archived trip`;

  const minutes = Math.round((Date.now() - new Date(last.properties.timestamp)) / 60000);
  const age =
    minutes < 60 ? `${minutes} min` : minutes < 2880 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} days`;
  const off = isTrackingOffEvent(last) ? " · tracking paused" : "";
  return `Live · last ping ${age} ago${off}`;
}

function renderTripPicker(config, trip) {
  const select = document.getElementById("trip-select");
  const note = document.getElementById("trip-note");
  if (note) note.textContent = trip.note || "";
  if (!select) return;

  select.innerHTML = "";
  config.trips
    .slice()
    .sort((a, b) => b.start.localeCompare(a.start)) // newest first
    .forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t.id;
      opt.textContent = t.name;
      opt.selected = t.id === trip.id;
      select.appendChild(opt);
    });
  select.disabled = config.trips.length < 2;
  select.onchange = () => {
    const params = new URLSearchParams(location.search);
    params.set("trip", select.value);
    location.search = params.toString();
  };
}

// Exposed globally for the Google Maps API callback in index.html
window.initMap = initMap;
