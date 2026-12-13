/**
 * day-view.js
 *
 * Groups GPS pings by the rider's local calendar day (timezone from each
 * ping's position, set in map-init.js) and highlights the selected day in
 * green on the map.
 */

function localDateKey(utcMs, tz) {
  return Geo.dateKey(typeof utcMs === "number" ? utcMs : Date.parse(utcMs), tz);
}

function groupFeaturesByDay(features) {
  const groups = {};
  features.forEach((f) => {
    const key = localDateKey(f.properties.timestamp, f.properties.tz);
    (groups[key] = groups[key] || []).push(f);
  });
  return groups;
}

function dayLabel(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(Date.UTC(y, m - 1, d));
}

// preserveSelection keeps the selected day across re-renders (photo-only
// days merged in, or a live refresh) instead of jumping to the latest day.
function renderDayList(groups, preserveSelection) {
  const container = document.getElementById("day-list");
  container.innerHTML = "";

  const sortedKeys = Object.keys(groups).sort();
  if (!sortedKeys.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = window.tracker.ride?.status === "planned" ? "Days appear once the ride starts." : "No GPS points for this ride.";
    container.appendChild(p);
    return;
  }

  sortedKeys.forEach((key) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "day-item";
    item.dataset.dayKey = key;
    const count = groups[key].length;
    item.textContent = dayLabel(key) + " ";
    const pts = document.createElement("span");
    pts.className = "pts";
    pts.textContent = count ? `${count} pts` : "photos";
    item.appendChild(pts);
    item.addEventListener("click", () => selectDay(key, groups[key], item, true));
    container.appendChild(item);
  });

  const keepKey = preserveSelection && window.tracker.currentDayKey && groups[window.tracker.currentDayKey];
  const keyToSelect = keepKey ? window.tracker.currentDayKey : sortedKeys[sortedKeys.length - 1];
  const itemToSelect = container.querySelector(`[data-day-key="${keyToSelect}"]`);
  selectDay(keyToSelect, groups[keyToSelect], itemToSelect, !preserveSelection);
}

function selectDay(dayKey, dayFeatures, itemEl, fit) {
  document.querySelectorAll(".day-item").forEach((el) => el.classList.remove("active"));
  if (itemEl) {
    itemEl.classList.add("active");
    // Phone: bring the chip into the sideways-scrolling row without moving the page.
    const row = itemEl.parentElement;
    if (row.scrollWidth > row.clientWidth) row.scrollLeft = itemEl.offsetLeft - row.offsetLeft - 12;
  }

  const map = window.tracker.map;
  (window.tracker.dayPolylines || []).forEach((line) => line.setMap(null));

  const sorted = sortedTrackFeatures(dayFeatures);
  window.tracker.dayPolylines = splitIntoTrackSegments(sorted).map((seg) => {
    const line = new google.maps.Polyline({
      path: featuresToPath(seg),
      strokeColor: "#4caf6a",
      strokeOpacity: 1,
      strokeWeight: 5,
      zIndex: 4,
    });
    line.setMap(map);
    return line;
  });
  window.tracker.currentDayKey = dayKey;

  if (fit && sorted.length) {
    const bounds = new google.maps.LatLngBounds();
    sorted.forEach((f) => bounds.extend({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }));
    fitBoundsClamped(map, bounds, 15);
  }

  document.dispatchEvent(new CustomEvent("tracker:day-selected", { detail: { dayKey, fit } }));
}

function rebuildDays(preserveSelection) {
  const groups = groupFeaturesByDay(window.tracker.trackData.features);
  (window.tracker.photoDayKeys || []).forEach((k) => (groups[k] = groups[k] || []));
  window.tracker.dayGroups = groups;
  renderDayList(groups, preserveSelection);
}

document.addEventListener("tracker:data-loaded", () => rebuildDays(false));
document.addEventListener("tracker:track-updated", () => rebuildDays(true));

// Called by photos.js: folds in days that have photos but no pings.
window.tracker.addPhotoOnlyDays = function (dayKeys) {
  window.tracker.photoDayKeys = dayKeys;
  const groups = window.tracker.dayGroups || {};
  if (dayKeys.some((k) => !groups[k])) rebuildDays(true);
};
