/**
 * day-view.js
 *
 * Groups track points by local calendar day and lets the user click a
 * day to highlight that day's segment in green on the map.
 *
 * Track timestamps are UTC (from the Garmin feed). Each trip in
 * data/trips.json lists its local offsets, so a trip that crosses a
 * timezone still groups points by the rider's local day:
 *   "timezones": [ { "from": "2026-07-04T00:00Z", "offsetHours": -6 },
 *                  { "from": "2026-07-11T12:00Z", "offsetHours": -7 } ]
 * Each offset applies from its "from" instant until the next entry.
 */

const DEFAULT_OFFSET_HOURS = 0; // only used if a trip lists no timezones

function tripTimezones() {
  return (window.tracker.trip?.timezones || [])
    .map((z) => ({ from: new Date(z.from).getTime(), offsetHours: z.offsetHours }))
    .sort((a, b) => a.from - b.from);
}

// Rider's local UTC offset (hours) at a given UTC instant.
function offsetHoursAt(utcMs) {
  const zones = tripTimezones();
  if (!zones.length) return DEFAULT_OFFSET_HOURS;
  let offset = zones[0].offsetHours; // instants before the first entry use the first offset
  zones.forEach((z) => {
    if (utcMs >= z.from) offset = z.offsetHours;
  });
  return offset;
}

// Uses getUTC*/setTime (not getHours/setHours) so the "local day" a
// timestamp falls on depends only on the trip's offsets, not on the
// viewer's own browser timezone. Without this, two people watching the
// same trip from different timezones would see different day groupings.
function toLocalDate(utcTimestamp) {
  const ms = new Date(utcTimestamp).getTime();
  return new Date(ms + offsetHoursAt(ms) * 3600000);
}

function localDateKey(utcTimestamp) {
  const d = toLocalDate(utcTimestamp);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function groupFeaturesByDay(features) {
  const groups = {};
  features.forEach((f) => {
    const key = localDateKey(f.properties.timestamp);
    if (!groups[key]) groups[key] = [];
    groups[key].push(f);
  });
  return groups;
}

// preserveSelection: keep the currently-selected day active across a
// re-render (used when photos.js merges in photo-only days later) rather
// than always jumping back to the most recent day.
function renderDayList(groups, preserveSelection) {
  const container = document.getElementById("day-list");
  container.innerHTML = "";

  const sortedKeys = Object.keys(groups).sort();
  if (!sortedKeys.length) {
    container.innerHTML = '<p class="muted">No track data yet.</p>';
    return;
  }

  sortedKeys.forEach((key) => {
    const item = document.createElement("div");
    item.className = "day-item";
    const count = groups[key].length;
    item.textContent = count ? `${key} (${count} pts)` : `${key} (photos only)`;
    item.dataset.dayKey = key;
    item.addEventListener("click", () => selectDay(key, groups[key], item));
    container.appendChild(item);
  });

  const keyToSelect =
    preserveSelection && window.tracker.currentDayKey && groups[window.tracker.currentDayKey]
      ? window.tracker.currentDayKey
      : sortedKeys[sortedKeys.length - 1]; // otherwise auto-select the most recent day
  const itemToSelect = container.querySelector(`[data-day-key="${keyToSelect}"]`);
  selectDay(keyToSelect, groups[keyToSelect], itemToSelect);
}

function selectDay(dayKey, dayFeatures, itemEl) {
  // Update active styling
  document.querySelectorAll(".day-item").forEach((el) => el.classList.remove("active"));
  if (itemEl) itemEl.classList.add("active");

  const map = window.tracker.map;

  // Clear previous day highlight
  (window.tracker.dayPolylines || []).forEach((line) => line.setMap(null));

  // Split on the same gap heuristic as the full track (map-init.js) so a
  // day that happens to span a tracking-off/on gap doesn't draw a
  // spurious connecting line either.
  const sorted = sortedTrackFeatures(dayFeatures);
  const segments = splitIntoTrackSegments(sorted);

  window.tracker.dayPolylines = segments.map((segmentFeatures) => {
    const dayPolyline = new google.maps.Polyline({
      path: featuresToPath(segmentFeatures),
      strokeColor: "#4caf6a", // green - matches --track-green
      strokeOpacity: 1,
      strokeWeight: 4,
    });
    dayPolyline.setMap(map);
    return dayPolyline;
  });
  window.tracker.currentDayKey = dayKey;

  if (sorted.length) {
    const bounds = new google.maps.LatLngBounds();
    sorted.forEach((f) => bounds.extend({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }));
    fitBoundsClamped(map, bounds, 15);
  }

  // Let photos.js know which day is active, once photo matching exists
  document.dispatchEvent(new CustomEvent("tracker:day-selected", { detail: { dayKey } }));
}

document.addEventListener("tracker:data-loaded", () => {
  const groups = groupFeaturesByDay(window.tracker.trackData.features);
  window.tracker.dayGroups = groups;
  renderDayList(groups);
});

// Called by photos.js once photos are matched - folds in any day that has
// photos but no track points (e.g. days the tracker was off or out of
// satellite view) so those days are still visible and selectable.
window.tracker.addPhotoOnlyDays = function (dayKeys) {
  const groups = window.tracker.dayGroups || {};
  let changed = false;
  dayKeys.forEach((key) => {
    if (!groups[key]) {
      groups[key] = [];
      changed = true;
    }
  });
  window.tracker.dayGroups = groups;
  if (changed) renderDayList(groups, true);
};
