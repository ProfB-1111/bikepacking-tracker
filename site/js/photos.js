/**
 * photos.js
 *
 * Lists the ride's Google Drive folder, places each photo on the map by its
 * EXIF capture time (interpolated between GPS pings, or along a recorded track), and shows the
 * selected day's photos as markers and thumbnails.
 *
 * EXIF times are local wall-clock time without a timezone. Each candidate
 * timezone the ride passes through is tried; the one whose matched
 * position lies in that same timezone wins.
 */

const DRIVE_API_KEY = "AIzaSyCOU64_AaprtMZFe5j8HQ-tC6I5l0wVYk8";
const LEGACY_DRIVE_FOLDER_ID = "1NMc7sxZqDqDuoXaF3DTgRtlBxaQuodTe"; // July 2026 photos

// Further than this from the nearest ping → placement flagged approximate.
const APPROX_THRESHOLD_MS = 2 * 60 * 60 * 1000;

let photoInfoWindow = null;

function ridePhotoFolderId() {
  const ride = window.tracker.ride || {};
  return ride.photosFolderId || (ride.legacyDefaultPhotos ? LEGACY_DRIVE_FOLDER_ID : null);
}

function inRideWindow(utcMs) {
  const ride = window.tracker.ride || {};
  const start = ride.startUtc ? Date.parse(ride.startUtc) : -Infinity;
  const end = ride.endUtc ? Date.parse(ride.endUtc) : Infinity;
  return utcMs >= start && utcMs < end;
}

async function fetchAllPhotoFiles(folderId) {
  const files = [];
  let pageToken = null;
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and mimeType contains 'image/' and trashed = false`,
      fields: "nextPageToken,files(id,name,thumbnailLink,imageMediaMetadata(time))",
      key: DRIVE_API_KEY,
      pageSize: "1000",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`);
    if (!res.ok) throw new Error(`Drive API error ${res.status} (is the folder shared "Anyone with the link"?)`);
    const data = await res.json();
    files.push(...(data.files || []));
    pageToken = data.nextPageToken || null;
  } while (pageToken);
  return files;
}

// GPS pings plus any recorded device track (dense, so photos land on the
// roads actually ridden), sorted by time.
function buildSortedTrack(trackData, trail) {
  return (trackData?.features || [])
    .map((f) => ({ t: Date.parse(f.properties.timestamp), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }))
    .concat((trail || []).map((q) => ({ t: q[0] * 1000, lat: q[2], lng: q[1] })))
    .sort((a, b) => a.t - b.t);
}

// Position at the photo's time, interpolated between the track points either side.
function matchPhotoLocation(utcMs, sortedTrack) {
  if (!sortedTrack.length) return null;
  let lo = 0, hi = sortedTrack.length; // first point at or after utcMs
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedTrack[mid].t < utcMs) lo = mid + 1;
    else hi = mid;
  }
  const idx = lo === sortedTrack.length ? -1 : lo;
  let before, after;
  if (idx === -1) before = after = sortedTrack[sortedTrack.length - 1];
  else if (idx === 0) before = after = sortedTrack[0];
  else [before, after] = [sortedTrack[idx - 1], sortedTrack[idx]];

  const nearest = Math.min(Math.abs(utcMs - before.t), Math.abs(utcMs - after.t));
  const frac = before.t === after.t ? 0 : Math.max(0, Math.min(1, (utcMs - before.t) / (after.t - before.t)));
  return {
    lat: before.lat + (after.lat - before.lat) * frac,
    lng: before.lng + (after.lng - before.lng) * frac,
    approximate: nearest > APPROX_THRESHOLD_MS,
  };
}

// "2026:07:16 08:00:00" (local, no zone) → { utcMs, tz, location }
function placePhoto(exifTime, sortedTrack, candidateZones) {
  const m = /^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(exifTime || "");
  if (!m) return null;
  const fields = m.slice(1).map(Number);
  let fallback = null;
  for (const tz of candidateZones) {
    const utcMs = Geo.zonedToUtc(fields, tz);
    const location = matchPhotoLocation(utcMs, sortedTrack);
    if (!location) return null;
    const result = { utcMs, tz, location };
    if (Geo.tzAt(location.lng, location.lat) === tz) return result;
    fallback = fallback || result;
  }
  return fallback;
}

// White camera badge ringed in the photo's day colour (dashed if approximate).
function cameraIconDataUrl(ring, approximate) {
  const dash = approximate ? ' stroke-dasharray="4,2.5"' : "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 26 26">` +
    `<circle cx="13" cy="13" r="10.5" fill="#ffffff" stroke="${ring}" stroke-width="3"${dash}/>` +
    `<path d="M8 10h2.2l1-1.6h3.6l1 1.6H18a1 1 0 0 1 1 1v5.4a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1z" fill="#2a2f33"/>` +
    `<circle cx="13" cy="14" r="1.9" fill="#ffffff"/></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function photoTimeLabel(photo) {
  return `${Geo.clock(photo.utcMs, photo.tz)} ${Geo.tzLabel(photo.utcMs, photo.tz)}`;
}

function dayColor(key) {
  return (window.tracker.days || []).find((d) => d.key === key)?.color || "#888888";
}

// Large preview: Drive serves any size via the thumbnail's =s<px> suffix.
function buildInfoWindowContent(photo) {
  const wrap = document.createElement("div");
  wrap.className = "photo-infowindow";
  const link = document.createElement("a");
  link.href = `https://drive.google.com/file/d/${encodeURIComponent(photo.id)}/view`;
  link.target = "_blank";
  link.rel = "noopener";
  const img = document.createElement("img");
  img.src = (photo.thumbnailLink || "").replace(/=s\d+$/, "=s1000");
  img.alt = photo.name;
  link.appendChild(img);
  wrap.appendChild(link);
  const time = document.createElement("div");
  time.className = "photo-time";
  time.textContent = `${dayLabel(photo.dayKey)} · ${photoTimeLabel(photo)} · tap photo for full size`;
  wrap.appendChild(time);
  if (photo.approximate) {
    const note = document.createElement("div");
    note.className = "photo-approx-note";
    note.textContent = "Approximate spot: no GPS ping near this time";
    wrap.appendChild(note);
  }
  return wrap;
}

function clearPhotoMarkers() {
  (window.tracker.photoMarkers || []).forEach((m) => m.setMap(null));
  window.tracker.photoMarkers = [];
}

function showPhoto(photo) {
  if (!photoInfoWindow) {
    const w = Math.min(420, Math.round(window.innerWidth * 0.86));
    photoInfoWindow = new google.maps.InfoWindow({ maxWidth: w });
  }
  photoInfoWindow.setContent(buildInfoWindowContent(photo));
  photoInfoWindow.open({ map: window.tracker.map, anchor: photo._marker });
}

// Every photo of the ride stays on the map; a focused day just fades the rest.
function renderPhotoMarkers() {
  clearPhotoMarkers();
  const focus = window.tracker.currentDayKey;
  window.tracker.photoMarkers = (window.tracker.photos || []).map((photo) => {
    const marker = new google.maps.Marker({
      position: { lat: photo.lat, lng: photo.lng },
      map: window.tracker.map,
      title: `${dayLabel(photo.dayKey)} ${photoTimeLabel(photo)}`,
      zIndex: 20,
      opacity: !focus || photo.dayKey === focus ? 1 : 0.45,
      icon: { url: cameraIconDataUrl(dayColor(photo.dayKey), photo.approximate), scaledSize: new google.maps.Size(32, 32), anchor: new google.maps.Point(16, 16) },
    });
    marker.addListener("click", () => showPhoto(photo));
    photo._marker = marker;
    return marker;
  });
}

function renderPhotoList(photos, emptyText) {
  const container = document.getElementById("photo-list");
  container.innerHTML = "";
  if (!photos.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = emptyText || "No photos for this day.";
    container.appendChild(p);
    return;
  }
  photos
    .slice()
    .sort((a, b) => a.utcMs - b.utcMs)
    .forEach((photo) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "photo-item" + (photo.approximate ? " approximate" : "");
      item.style.setProperty("--day", dayColor(photo.dayKey));
      const img = document.createElement("img");
      img.src = photo.thumbnailLink;
      img.alt = photo.name;
      img.loading = "lazy";
      item.appendChild(img);
      const meta = document.createElement("div");
      meta.className = "photo-item-meta";
      const time = document.createElement("div");
      time.className = "photo-item-time";
      time.textContent = window.tracker.currentDayKey ? photoTimeLabel(photo) : `${dayLabel(photo.dayKey).replace(/^\w+, /, "")} ${Geo.clock(photo.utcMs, photo.tz)}`;
      meta.appendChild(time);
      if (photo.approximate) {
        const approx = document.createElement("div");
        approx.className = "photo-item-approx";
        approx.textContent = "approx. spot";
        meta.appendChild(approx);
      }
      item.appendChild(meta);
      item.addEventListener("click", () => {
        window.tracker.map.panTo({ lat: photo.lat, lng: photo.lng });
        showPhoto(photo);
        document.getElementById("map").scrollIntoView({ behavior: "smooth", block: "start" });
      });
      container.appendChild(item);
    });
}

// No day focused: all of the ride's photos. A focused day: just that day's.
function renderPhotos() {
  if (!window.tracker.photos) return;
  const focus = window.tracker.currentDayKey;
  const list = focus ? window.tracker.photos.filter((p) => p.dayKey === focus) : window.tracker.photos;
  renderPhotoMarkers();
  renderPhotoList(list, focus ? "No photos for this day." : "No photos yet.");
}

async function initPhotos() {
  const folderId = ridePhotoFolderId();
  if (!folderId) {
    window.tracker.photos = [];
    renderPhotoList([], "No photo folder linked to this ride.");
    return;
  }
  renderPhotoList([], "Loading photos…");

  try {
    const files = await fetchAllPhotoFiles(folderId);
    const sortedTrack = buildSortedTrack(window.tracker.trackData, window.tracker.trail);
    const zones = [...new Set(window.tracker.trackData.features.map((f) => f.properties.tz))];
    if (!zones.length) zones.push(routeTimezone(window.tracker.ride));

    const photos = [];
    files.forEach((file) => {
      const placed = placePhoto(file.imageMediaMetadata?.time, sortedTrack, zones);
      if (!placed || !inRideWindow(placed.utcMs)) return;
      photos.push({
        id: file.id,
        name: file.name,
        thumbnailLink: file.thumbnailLink,
        utcMs: placed.utcMs,
        tz: placed.tz,
        dayKey: Geo.dateKey(placed.utcMs, placed.tz),
        lat: placed.location.lat,
        lng: placed.location.lng,
        approximate: placed.location.approximate,
      });
    });

    window.tracker.photos = photos;
    const counts = {};
    photos.forEach((p) => (counts[p.dayKey] = (counts[p.dayKey] || 0) + 1));
    window.tracker.setPhotoDays(counts);
    renderPhotos();
  } catch (err) {
    console.error(err);
    window.tracker.photos = [];
    renderPhotoList([], err.message);
  }
}

document.addEventListener("tracker:data-loaded", initPhotos);
document.addEventListener("tracker:track-updated", initPhotos); // new pings may place new photos
document.addEventListener("tracker:day-selected", renderPhotos);
