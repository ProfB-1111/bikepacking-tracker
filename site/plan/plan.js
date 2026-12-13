/**
 * plan.js — offline ride planner.
 *
 * Pick a ride and one of its routes (the main routes chained start→finish, or
 * an alternate), set two points on it (tap the map, drag the markers, drag
 * across the profile, or use the phone's GPS), and read the distance, climb,
 * descent and high/low between them.
 *
 * Offline: the service worker (sw.js) keeps the app itself; this file keeps
 * the ride list, rides and routes in Cache Storage ("plan-data") every time
 * they load, and "Download for offline" stores the ride's map extract
 * (a .pmtiles file built by the Offline map workflow) there too.
 */
(function () {
  const API_FALLBACK = "https://bikepacking-feed.benej435.workers.dev";
  const DATA_CACHE = "plan-data-v1";
  const NET_TIMEOUT_MS = 5000;
  const TAP_PX = 44;          // a map tap this close to the route picks a point
  const HYSTERESIS_M = 3;     // climb/descent ignore wiggles smaller than this
  const GLYPHS = "https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf";
  const SPRITE = "https://protomaps.github.io/basemaps-assets/sprites/v4/light";
  const PREF_KEY = "ridePlanner.v1";

  const $ = (id) => document.getElementById(id);
  const S = { api: API_FALLBACK, rides: [], ride: null, routes: [], routeIdx: 0, a: null, b: null, me: null, map: null, tiles: null, markers: {} };

  // ---------- small helpers ----------

  function toast(msg, ms = 2800) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.hidden = true), ms);
  }

  function prefs(update) {
    let p = {};
    try { p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}"); } catch (e) { /* ignore */ }
    if (update) {
      p = { ...p, ...update };
      try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* ignore */ }
    }
    return p;
  }

  // Network first (short timeout), stored copy when offline.
  async function cachedJson(url) {
    const cache = await caches.open(DATA_CACHE);
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), NET_TIMEOUT_MS);
      const res = await fetch(url, { signal: ctl.signal, cache: "no-store" });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await cache.put(url, res.clone());
      return await res.json();
    } catch (err) {
      const hit = await cache.match(url);
      if (hit) return hit.json();
      throw err;
    }
  }

  function setNet() {
    const el = $("net");
    el.dataset.state = navigator.onLine ? "online" : "offline";
    el.textContent = navigator.onLine ? "Online" : "Offline";
  }

  // ---------- route geometry ----------

  // One chained route: lines [{coords, cum, offset}], totalM; plus a flat
  // point list for the profile and stats.
  function chainRoute(features, name, role) {
    const days = Progress.build([], features, () => []);
    const route = days.route;
    const pts = [];
    route.lines.forEach((l) => l.coords.forEach((c, i) => pts.push({ m: l.offset + l.cum[i], lon: c[0], lat: c[1], e: Number.isFinite(c[2]) ? c[2] : null })));
    return { name, role, lines: route.lines, totalM: route.totalM, pts, hasEle: pts.some((p) => p.e != null) };
  }

  // Nearest point on the route to (lon, lat) → {m, lon, lat, e, d (metres away)}.
  function snap(route, lon, lat) {
    const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110540;
    let best = null;
    route.lines.forEach((l) => {
      const c = l.coords;
      for (let i = 0; i < c.length - 1; i++) {
        const ax = (c[i][0] - lon) * kx, ay = (c[i][1] - lat) * ky;
        const bx = (c[i + 1][0] - lon) * kx, by = (c[i + 1][1] - lat) * ky;
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = ax + t * dx, ey = ay + t * dy, d2 = ex * ex + ey * ey;
        if (!best || d2 < best.d2) best = { d2, l, i, t };
      }
    });
    if (!best) return null;
    const { l, i, t } = best;
    return { m: l.offset + l.cum[i] + t * (l.cum[i + 1] - l.cum[i]), ...lerp(l.coords[i], l.coords[i + 1], t), d: Math.sqrt(best.d2) };
  }

  function reversed(features) {
    return features.map((f) => {
      const g = f.geometry || {};
      if (g.type === "LineString") return { ...f, geometry: { ...g, coordinates: g.coordinates.slice().reverse() } };
      if (g.type === "MultiLineString") return { ...f, geometry: { ...g, coordinates: g.coordinates.map((c) => c.slice().reverse()).reverse() } };
      return f;
    }).reverse();
  }

  function lerp(a, b, t) {
    const e = Number.isFinite(a[2]) && Number.isFinite(b[2]) ? a[2] + (b[2] - a[2]) * t : null;
    return { lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, e };
  }

  // Point at a distance along the route.
  function pointAt(route, m) {
    m = Math.max(0, Math.min(route.totalM, m));
    const l = route.lines.find((x) => m <= x.offset + x.cum[x.cum.length - 1] + 1e-6) || route.lines[route.lines.length - 1];
    const local = m - l.offset;
    let lo = 0, hi = l.cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (l.cum[mid] <= local) lo = mid;
      else hi = mid;
    }
    const seg = l.cum[hi] - l.cum[lo];
    return { m, ...lerp(l.coords[lo], l.coords[hi], seg ? (local - l.cum[lo]) / seg : 0) };
  }

  // Stats between two distances along the route.
  function statsBetween(route, m0, m1) {
    if (m1 < m0) [m0, m1] = [m1, m0];
    const inner = route.pts.filter((p) => p.m > m0 && p.m < m1);
    const pts = [pointAt(route, m0), ...inner, pointAt(route, m1)].filter((p) => p.e != null);
    let up = 0, down = 0, hi = -Infinity, lo = Infinity;
    let anchor = pts.length ? pts[0].e : null;
    pts.forEach((p) => {
      hi = Math.max(hi, p.e);
      lo = Math.min(lo, p.e);
      const d = p.e - anchor;
      if (d >= HYSTERESIS_M) { up += d; anchor = p.e; }
      else if (d <= -HYSTERESIS_M) { down -= d; anchor = p.e; }
    });
    return { dist: m1 - m0, up, down, hi, lo, hasEle: pts.length > 1, m0, m1 };
  }

  // ---------- map ----------

  function baseStyle(tilesUrl) {
    const style = { version: 8, sources: {}, layers: [] };
    if (tilesUrl) {
      style.glyphs = GLYPHS;
      style.sprite = SPRITE;
      style.sources.protomaps = { type: "vector", url: tilesUrl, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a>' };
      style.layers = basemaps.layers("protomaps", basemaps.namedFlavor("light"), { lang: "en" });
    } else {
      style.layers = [{ id: "background", type: "background", paint: { "background-color": "#dcd9d3" } }];
    }
    return style;
  }

  function initMap() {
    const protocol = new pmtiles.Protocol();
    maplibregl.addProtocol("pmtiles", protocol.tile);
    S.protocol = protocol;
    S.map = new maplibregl.Map({ container: "map", style: baseStyle(null), center: [-120.5, 44], zoom: 6, attributionControl: { compact: true } });
    S.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    S.map.addControl(new maplibregl.ScaleControl({ unit: Units.metric ? "metric" : "imperial" }), "bottom-left");
    S.map.on("click", onMapClick);
    S.map.on("style.load", addOverlays);
  }

  // Our layers sit on top of whichever basemap style is loaded.
  function addOverlays() {
    const m = S.map;
    if (m.getSource("routes")) return;
    m.addSource("routes", { type: "geojson", data: routesGeoJson() });
    m.addSource("sel", { type: "geojson", data: selGeoJson() });
    m.addLayer({ id: "routes-casing", type: "line", source: "routes", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": ["case", ["get", "active"], 7, 5], "line-opacity": ["case", ["get", "active"], 0.9, 0.5] } });
    m.addLayer({ id: "routes-alt", type: "line", source: "routes", filter: ["==", ["get", "role"], "alt"], layout: { "line-join": "round" }, paint: { "line-color": "#4a90e2", "line-width": ["case", ["get", "active"], 4, 3], "line-dasharray": [2, 1.5], "line-opacity": ["case", ["get", "active"], 1, 0.55] } });
    m.addLayer({ id: "routes-main", type: "line", source: "routes", filter: ["!=", ["get", "role"], "alt"], layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#1e4fb4", "line-width": ["case", ["get", "active"], 4.5, 3], "line-opacity": ["case", ["get", "active"], 1, 0.55] } });
    m.addLayer({ id: "sel-casing", type: "line", source: "sel", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 10 } });
    m.addLayer({ id: "sel", type: "line", source: "sel", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ff6a00", "line-width": 6 } });
  }

  const routeKeyOf = (r) => `${r.role}:${r.name}`;

  // Single main-route files are only drawn while chosen (the whole main route covers them).
  function routesGeoJson() {
    const features = [];
    S.routes.forEach((r, idx) => (r.role !== "part" || idx === S.routeIdx) && r.lines.forEach((l) => features.push({
      type: "Feature",
      properties: { role: r.role, active: idx === S.routeIdx },
      geometry: { type: "LineString", coordinates: l.coords.map((c) => [c[0], c[1]]) },
    })));
    return { type: "FeatureCollection", features };
  }

  function selGeoJson() {
    const r = S.routes[S.routeIdx];
    if (!r || S.a == null || S.b == null) return { type: "FeatureCollection", features: [] };
    const [m0, m1] = [Math.min(S.a, S.b), Math.max(S.a, S.b)];
    const coords = [pointAt(r, m0), ...r.pts.filter((p) => p.m > m0 && p.m < m1), pointAt(r, m1)].map((p) => [p.lon, p.lat]);
    return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } }] };
  }

  function refreshMapData() {
    S.map.getSource("routes")?.setData(routesGeoJson());
    S.map.getSource("sel")?.setData(selGeoJson());
  }

  async function setBasemap() {
    const id = S.ride?.id;
    let url = null;
    const stored = id && (await storedTiles(id));
    if (stored) {
      const file = new File([await stored.blob()], `${id}.pmtiles`);
      const p = new pmtiles.PMTiles(new pmtiles.FileSource(file));
      S.protocol.add(p);
      url = `pmtiles://${p.source.getKey()}`;
      S.mapSource = "offline";
    } else if (id && navigator.onLine && S.meta) {
      url = `pmtiles://${S.api}/tiles/${id}.pmtiles`;
      S.mapSource = "online";
    } else {
      S.mapSource = null;
    }
    S.map.setStyle(baseStyle(url), { diff: false }); // full reload, so our layers are re-added on style.load
    const note = $("map-note");
    note.hidden = !!url;
    note.onclick = () => (note.hidden = true);
    note.textContent = navigator.onLine
      ? "No offline map for this ride yet. It's built automatically within a day after its routes are added."
      : "Map not downloaded for this ride: only the routes are shown. Download it next time you have signal.";
  }

  function onMapClick(e) {
    const r = S.routes[S.routeIdx];
    if (!r) return;
    const sn = snap(r, e.lngLat.lng, e.lngLat.lat);
    if (!sn) return;
    const px = S.map.project([sn.lon, sn.lat]);
    if (Math.hypot(px.x - e.point.x, px.y - e.point.y) > TAP_PX) return toast("Tap closer to the route");
    placePoint(sn.m);
  }

  // First tap sets A, the second B; after that the nearer of the two moves.
  function placePoint(m) {
    if (S.a == null) S.a = m;
    else if (S.b == null) S.b = m;
    else if (Math.abs(m - S.a) < Math.abs(m - S.b)) S.a = m;
    else S.b = m;
    update();
  }

  function pinElement(letter) {
    const el = document.createElement("div");
    el.className = `pin ${letter.toLowerCase()}`;
    el.textContent = letter;
    return el;
  }

  function syncMarkers() {
    const r = S.routes[S.routeIdx];
    ["a", "b"].forEach((k) => {
      const m = S[k];
      if (m == null || !r) {
        S.markers[k]?.remove();
        S.markers[k] = null;
        return;
      }
      const p = pointAt(r, m);
      if (!S.markers[k]) {
        const mk = new maplibregl.Marker({ element: pinElement(k.toUpperCase()), draggable: true, anchor: "center" });
        mk.on("dragend", () => {
          const ll = mk.getLngLat();
          const sn = snap(S.routes[S.routeIdx], ll.lng, ll.lat);
          if (sn) S[k] = sn.m;
          update();
        });
        S.markers[k] = mk;
      }
      S.markers[k].setLngLat([p.lon, p.lat]).addTo(S.map);
    });
  }

  function fitSelection() {
    const r = S.routes[S.routeIdx];
    if (!r) return;
    let pts = r.pts;
    if (S.a != null && S.b != null) {
      const [m0, m1] = [Math.min(S.a, S.b), Math.max(S.a, S.b)];
      pts = [pointAt(r, m0), ...r.pts.filter((p) => p.m > m0 && p.m < m1), pointAt(r, m1)];
    }
    if (!pts.length) return;
    const b = new maplibregl.LngLatBounds([pts[0].lon, pts[0].lat], [pts[0].lon, pts[0].lat]);
    pts.forEach((p) => b.extend([p.lon, p.lat]));
    S.map.fitBounds(b, { padding: 40, maxZoom: 14, duration: 600 });
  }

  // ---------- stats + profile ----------

  function fmtDist(m) {
    const v = Units.dist(m);
    return `${v < 100 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US")} ${Units.distUnit()}`;
  }

  function update() {
    const r = S.routes[S.routeIdx];
    syncMarkers();
    refreshMapData();
    const set = (id, v) => ($(id).textContent = v);
    if (!r || S.a == null || S.b == null) {
      ["s-dist", "s-up", "s-down", "s-hilo"].forEach((id) => set(id, "–"));
      set("s-pos", S.a != null && r ? `A at ${fmtDist(S.a)}` : "–");
      $("hint").hidden = false;
      $("hint").textContent = !r ? "This ride has no routes yet." : S.a == null ? "Tap the route to set point A, then point B. Drag the markers to adjust, or drag across the profile." : "Now tap the route to set point B.";
    } else {
      const st = statsBetween(r, S.a, S.b);
      set("s-dist", fmtDist(st.dist));
      set("s-up", st.hasEle ? `↑ ${Units.fmtElev(st.up)}` : "no elevation");
      set("s-down", st.hasEle ? `↓ ${Units.fmtElev(st.down)}` : "–");
      set("s-hilo", st.hasEle ? `${Units.fmtElev(st.hi)} / ${Units.fmtElev(st.lo)}` : "–");
      set("s-pos", `${fmtDist(st.m0)} → ${fmtDist(st.m1)} of ${fmtDist(r.totalM)}`);
      $("hint").hidden = true;
    }
    drawProfile();
    if (S.ride && r) prefs({ [`sel:${S.ride.id}`]: { route: routeKeyOf(r), a: S.a, b: S.b } });
  }

  const PM = { l: 44, r: 8, t: 8, b: 18 };

  function drawProfile() {
    const svg = $("profile");
    const r = S.routes[S.routeIdx];
    const W = svg.clientWidth || 360, H = svg.clientHeight || 120;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    if (!r || !r.hasEle) {
      svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" class="pf-axis">${r ? "No elevation for this route (add it on the admin page)" : ""}</text>`;
      return;
    }
    const pts = r.pts.filter((p) => p.e != null);
    let e0 = Math.min(...pts.map((p) => p.e)), e1 = Math.max(...pts.map((p) => p.e));
    const pad = Math.max(20, (e1 - e0) * 0.1);
    e0 -= pad; e1 += pad;
    const X = (m) => PM.l + (m / r.totalM) * (W - PM.l - PM.r);
    const Y = (e) => PM.t + (1 - (e - e0) / (e1 - e0)) * (H - PM.t - PM.b);
    const step = Math.max(1, Math.floor(pts.length / (W * 1.5)));
    const thin = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    const line = thin.map((p, i) => `${i ? "L" : "M"}${X(p.m).toFixed(1)},${Y(p.e).toFixed(1)}`).join("");
    const base = H - PM.b;
    let out = "";
    const eStep = niceStep(Units.elev(e1) - Units.elev(e0), 3);
    for (let v = Math.ceil(Units.elev(e0) / eStep) * eStep; v <= Units.elev(e1); v += eStep) {
      const y = Y(Units.metric ? v : v / 3.28084);
      out += `<line x1="${PM.l}" x2="${W - PM.r}" y1="${y}" y2="${y}" class="pf-grid"/><text x="${PM.l - 5}" y="${y + 3}" text-anchor="end" class="pf-axis">${Math.round(v).toLocaleString("en-US")}</text>`;
    }
    const dTot = Units.dist(r.totalM), dStep = niceStep(dTot, Math.max(3, Math.floor(W / 90)));
    for (let v = 0; v <= dTot; v += dStep) {
      const m = Units.metric ? v * 1000 : v * 1609.344;
      out += `<text x="${X(m)}" y="${H - 4}" text-anchor="middle" class="pf-axis">${Math.round(v).toLocaleString("en-US")}</text>`;
    }
    out += `<path d="${line}L${X(r.totalM)},${base}L${X(0)},${base}Z" fill="#1e4fb4" fill-opacity="0.25"/><path d="${line}" fill="none" stroke="#4a90e2" stroke-width="1.5"/>`;
    if (S.a != null && S.b != null) {
      const [m0, m1] = [Math.min(S.a, S.b), Math.max(S.a, S.b)];
      const sel = [pointAt(r, m0), ...pts.filter((p) => p.m > m0 && p.m < m1), pointAt(r, m1)].filter((p) => p.e != null);
      if (sel.length > 1) {
        const sl = sel.map((p, i) => `${i ? "L" : "M"}${X(p.m).toFixed(1)},${Y(p.e).toFixed(1)}`).join("");
        out += `<path d="${sl}L${X(m1)},${base}L${X(m0)},${base}Z" fill="#ff6a00" fill-opacity="0.25"/><path d="${sl}" fill="none" stroke="#ff6a00" stroke-width="2.5"/>`;
      }
    }
    [["a", "A", "#ff6a00"], ["b", "B", "#b4235a"]].forEach(([k, label, col]) => {
      if (S[k] == null) return;
      const x = X(S[k]);
      out += `<line x1="${x}" x2="${x}" y1="${PM.t}" y2="${base}" stroke="${col}" stroke-width="1.5" stroke-dasharray="3 2"/><text x="${x + 3}" y="${PM.t + 9}" class="pf-axis" style="fill:${col};font-weight:700">${label}</text>`;
    });
    if (S.me && S.me.route === S.routeIdx) {
      const p = pointAt(r, S.me.m);
      if (p.e != null) out += `<circle cx="${X(p.m)}" cy="${Y(p.e)}" r="4.5" fill="#2f7bf6" stroke="#fff" stroke-width="1.5"/>`;
    }
    svg.innerHTML = out;
    S.profileX = (clientX) => {
      const rect = svg.getBoundingClientRect();
      return Math.max(0, Math.min(r.totalM, ((clientX - rect.left - PM.l) / (W - PM.l - PM.r)) * r.totalM));
    };
  }

  function niceStep(range, target) {
    const raw = Math.max(range, 1e-6) / target;
    const mag = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) || 10 * mag;
  }

  // Drag across the profile to select a stretch; a tap places a point.
  function profileGestures() {
    const svg = $("profile");
    let start = null;
    svg.addEventListener("pointerdown", (e) => {
      if (!S.profileX || !S.routes[S.routeIdx]) return;
      try { svg.setPointerCapture(e.pointerId); } catch (_) {}
      start = { x: e.clientX, y: e.clientY, m: S.profileX(e.clientX), moved: false };
    });
    svg.addEventListener("pointermove", (e) => {
      if (!start) return;
      if (!start.moved && Math.abs(e.clientX - start.x) < 6) return;
      start.moved = true;
      S.a = start.m;
      S.b = S.profileX(e.clientX);
      update();
    });
    const end = (e) => {
      if (!start) return;
      if (!start.moved && e.type === "pointerup") placePoint(start.m);
      else if (start.moved) fitSelection();
      start = null;
    };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
  }

  // ---------- my location (GPS works without signal) ----------

  function locate(setA) {
    if (!navigator.geolocation) return toast("Location isn't available on this device");
    toast("Finding your location…", 8000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { longitude: lon, latitude: lat } = pos.coords;
        if (!S.markers.me) {
          const el = document.createElement("div");
          el.className = "me";
          S.markers.me = new maplibregl.Marker({ element: el });
        }
        S.markers.me.setLngLat([lon, lat]).addTo(S.map);
        const r = S.routes[S.routeIdx];
        const sn = r && snap(r, lon, lat);
        S.me = sn ? { m: sn.m, route: S.routeIdx, d: sn.d } : null;
        if (setA && sn) {
          S.a = sn.m;
          update();
          toast(sn.d > 1000 ? `You're ${fmtDist(sn.d)} from the route; A is at the nearest point on it` : "A set to your location");
        } else {
          drawProfile();
          document.getElementById("toast").hidden = true;
          S.map.easeTo({ center: [lon, lat], zoom: Math.max(S.map.getZoom(), 12) });
        }
      },
      (err) => toast(err.code === 1 ? "Location permission is off for this site" : "Couldn't get a GPS fix; try again in the open"),
      { enableHighAccuracy: true, timeout: 30000, maximumAge: 60000 },
    );
  }

  // ---------- offline map ----------

  const tilesUrl = (id) => `${S.api}/tiles/${id}.pmtiles`;
  // (Cache Storage ignores #fragments, so the stored map's details need their own URL.)
  const metaKey = (id) => `${S.api}/tiles/${id}.stored-meta.json`;

  async function storedTiles(id) {
    const cache = await caches.open(DATA_CACHE);
    return cache.match(tilesUrl(id));
  }

  async function storedMeta(id) {
    const cache = await caches.open(DATA_CACHE);
    const hit = await cache.match(metaKey(id));
    return hit ? hit.json() : null;
  }

  const mb = (bytes) => `${Math.max(1, Math.round(bytes / 1048576)).toLocaleString("en-US")} MB`;
  const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  async function renderOffline() {
    const id = S.ride?.id;
    const status = $("off-status");
    const dl = $("btn-download"), rm = $("btn-remove");
    if (!id) return;
    const have = await storedMeta(id);
    const routesNow = routesKey(S.ride);
    let text;
    if (have) {
      text = `Downloaded ✓ ${mb(have.bytes)} · map built ${day(have.built)}.`;
      if (S.meta && S.meta.built !== have.built) text += ` A newer map (${mb(S.meta.bytes)}, built ${day(S.meta.built)}) is available.`;
      else if (have.routesKey && have.routesKey !== routesNow) text += " The routes changed since; the map will be rebuilt within a day.";
    } else if (S.meta) {
      text = `Not downloaded. Map ready: ${mb(S.meta.bytes)}, built ${day(S.meta.built)}${S.meta.places?.length ? ` (includes ${S.meta.places.length} towns/cities)` : ""}.`;
    } else {
      text = navigator.onLine ? "No offline map built for this ride yet; it's made automatically within a day after routes are added." : "Not downloaded. Connect to download.";
    }
    try {
      const est = await navigator.storage?.estimate?.();
      if (est?.quota) text += ` Phone space for this app: ${mb(est.quota - (est.usage || 0))} free.`;
    } catch (e) { /* ignore */ }
    status.textContent = text;
    dl.hidden = !(navigator.onLine && S.meta && (!have || S.meta.built !== have.built));
    dl.textContent = have ? "Update offline map" : "Download for offline";
    rm.hidden = !have;
  }

  function routesKey(ride) {
    return (ride.routes || []).filter((r) => r.visible !== false).map((r) => `${r.id}:${r.version || 0}`).sort().join(",");
  }

  async function download() {
    const id = S.ride.id, meta = S.meta;
    const bar = $("off-bar"), prog = $("off-progress"), btn = $("btn-download");
    btn.disabled = true;
    prog.hidden = false;
    try {
      try { await navigator.storage?.persist?.(); } catch (e) { /* ignore */ }
      const res = await fetch(tilesUrl(id), { cache: "no-store" });
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
      const total = Number(res.headers.get("Content-Length")) || meta.bytes || 0;
      let got = 0;
      const counted = res.body.pipeThrough(new TransformStream({
        transform(chunk, ctl) {
          got += chunk.byteLength;
          if (total) bar.style.width = `${Math.min(100, (got / total) * 100).toFixed(1)}%`;
          $("off-status").textContent = `Downloading… ${mb(got)}${total ? ` of ${mb(total)}` : ""}`;
          ctl.enqueue(chunk);
        },
      }));
      const cache = await caches.open(DATA_CACHE);
      await cache.put(tilesUrl(id), new Response(counted, { headers: { "Content-Type": "application/octet-stream" } }));
      await cache.put(metaKey(id), new Response(JSON.stringify(meta), { headers: { "Content-Type": "application/json" } }));
      // Routes for every view of this ride are already cached by loading them; keep the ride list too.
      await cachedJson(`${S.api}/rides`).catch(() => {});
      toast("Offline map saved");
      await setBasemap();
    } catch (err) {
      toast(err.name === "QuotaExceededError" ? "Not enough space on the phone for this map" : err.message, 6000);
    } finally {
      btn.disabled = false;
      prog.hidden = true;
      bar.style.width = "0";
      renderOffline();
    }
  }

  async function removeDownload() {
    const cache = await caches.open(DATA_CACHE);
    await cache.delete(tilesUrl(S.ride.id));
    await cache.delete(metaKey(S.ride.id));
    toast("Offline map removed");
    await setBasemap();
    renderOffline();
  }

  // ---------- rides ----------

  function pickDefault(rides) {
    const saved = prefs().ride;
    if (saved && rides.some((r) => r.id === saved)) return saved;
    const now = Date.now();
    const live = rides.find((r) => !r.archived && r.startUtc && Date.parse(r.startUtc) <= now);
    const next = rides.filter((r) => !r.archived && r.startUtc && Date.parse(r.startUtc) > now).sort((a, b) => a.startUtc.localeCompare(b.startUtc))[0];
    return (live || next || rides[0])?.id;
  }

  async function loadRide(id) {
    prefs({ ride: id });
    S.ride = await cachedJson(`${S.api}/rides/${id}`);
    const visible = (S.ride.routes || []).filter((r) => r.visible !== false);
    const loaded = await Promise.all(visible.map(async (r) => {
      try { return { meta: r, geo: await cachedJson(`${S.api}/rides/${S.ride.id}/routes/${r.id}?v=${r.version || S.ride.version}`) }; }
      catch (e) { return null; }
    }));
    const ok = loaded.filter(Boolean);
    const mains = ok.filter((x) => x.meta.role !== "alt");
    S.routes = [];
    if (mains.length) S.routes.push(chainRoute(mains.flatMap((x) => x.geo.features), mains.length > 1 ? "Whole main route" : mains[0].meta.name || "Main route", "main"));
    if (mains.length > 1) {
      // Each main route file on its own, in route order (by where it starts along the whole route).
      const whole = S.routes[0];
      mains
        .map((x) => {
          let part = chainRoute(x.geo.features, x.meta.name || "Main route file", "part");
          const at = (p) => (p ? snap(whole, p.lon, p.lat)?.m ?? 0 : 0);
          // Ride it in the same direction as the whole route (climbs stay climbs).
          if (at(part.pts[0]) > at(part.pts[part.pts.length - 1])) {
            part = chainRoute(reversed(x.geo.features), part.name, "part");
          }
          part.startM = at(part.pts[0]);
          return part;
        })
        .sort((a, b) => a.startM - b.startM)
        .forEach((part) => S.routes.push(part));
    }
    ok.filter((x) => x.meta.role === "alt").forEach((x) => S.routes.push(chainRoute(x.geo.features, x.meta.name || "Alternate", "alt")));
    S.routes = S.routes.filter((r) => r.lines.length);
    if (ok.length < visible.length) toast("Some routes aren't stored on this phone yet");

    const sel = prefs()[`sel:${id}`] || {};
    const savedIdx = S.routes.findIndex((r) => routeKeyOf(r) === sel.route);
    S.routeIdx = savedIdx >= 0 ? savedIdx : 0;
    S.a = sel.a ?? null;
    S.b = sel.b ?? null;
    S.me = null;
    S.byRoute = {};
    renderTabs();

    S.meta = null;
    if (navigator.onLine) {
      try {
        const res = await fetch(`${S.api}/tiles/${id}.json`, { cache: "no-store" });
        if (res.ok) S.meta = await res.json();
      } catch (e) { /* offline or not built */ }
    }
    await setBasemap();
    renderOffline();
    update();
    S.map.once("idle", fitSelection);
  }

  // Route picker: the whole main route, each main route file on its own
  // (for a day's section), and each alternate.
  function renderTabs() {
    const box = $("route-tabs");
    box.textContent = "";
    const sel = document.createElement("select");
    sel.id = "route-pick";
    sel.setAttribute("aria-label", "Route to plan on");
    const groups = [["main", null], ["part", "Main route, one file"], ["alt", "Alternates"]];
    groups.forEach(([role, label]) => {
      const items = S.routes.map((r, i) => [r, i]).filter(([r]) => r.role === role);
      if (!items.length) return;
      const parent = label ? document.createElement("optgroup") : sel;
      if (label) parent.label = label;
      items.forEach(([r, i]) => {
        const o = document.createElement("option");
        o.value = String(i);
        o.textContent = `${r.name} · ${fmtDist(r.totalM)}`;
        parent.appendChild(o);
      });
      if (label) sel.appendChild(parent);
    });
    sel.value = String(S.routeIdx);
    sel.addEventListener("change", () => selectRoute(Number(sel.value)));
    box.appendChild(sel);
  }

  function selectRoute(i) {
    if (i === S.routeIdx || !S.routes[i]) return;
    const r = S.routes[i], old = S.routes[S.routeIdx];
    // Keep the same stretch by moving A/B to the nearest points on the new
    // route (dropped if more than 2 km away), unless this route has its own.
    const move = (m) => {
      if (m == null) return null;
      const p = pointAt(old, m);
      const sn = snap(r, p.lon, p.lat);
      return sn && sn.d <= 2000 ? sn.m : null;
    };
    S.byRoute = S.byRoute || {};
    S.byRoute[S.routeIdx] = { a: S.a, b: S.b };
    const back = S.byRoute[i];
    if (back && (back.a != null || back.b != null)) {
      S.a = back.a;
      S.b = back.b;
    } else {
      S.a = move(S.a);
      S.b = move(S.b);
      if (S.a == null && S.b != null) [S.a, S.b] = [S.b, null];
      if (S.a != null && S.b != null && Math.abs(S.a - S.b) < 50) S.b = null;
    }
    S.routeIdx = i;
    renderTabs();
    update();
    fitSelection();
  }

  async function start() {
    setNet();
    window.addEventListener("online", () => { setNet(); if (S.ride) loadRide(S.ride.id); });
    window.addEventListener("offline", () => { setNet(); renderOffline(); });
    try {
      const cfg = await cachedJson("../../data/trips.json");
      if (cfg.feedProxy) S.api = cfg.feedProxy.replace(/\/$/, "");
    } catch (e) { /* use the fallback */ }
    initMap();
    profileGestures();
    $("btn-a-here").addEventListener("click", () => locate(true));
    $("btn-locate").addEventListener("click", () => locate(false));
    $("btn-swap").addEventListener("click", () => { [S.a, S.b] = [S.b, S.a]; update(); });
    $("btn-clear").addEventListener("click", () => { S.a = S.b = null; update(); });
    $("btn-fit").addEventListener("click", fitSelection);
    $("btn-download").addEventListener("click", download);
    $("btn-remove").addEventListener("click", removeDownload);
    document.addEventListener("tracker:units-changed", () => { renderTabs(); update(); });
    new ResizeObserver(() => drawProfile()).observe($("profile"));

    try {
      S.rides = await cachedJson(`${S.api}/rides`);
    } catch (e) {
      $("hint").textContent = "No rides stored on this phone yet. Open the planner once with signal.";
      return;
    }
    const sel = $("ride");
    S.rides.forEach((r) => {
      const o = document.createElement("option");
      o.value = r.id;
      o.textContent = r.name;
      sel.appendChild(o);
    });
    sel.value = pickDefault(S.rides);
    sel.addEventListener("change", () => loadRide(sel.value).catch((e) => toast(`Couldn't open that ride offline (${e.message})`, 5000)));
    await loadRide(sel.value).catch((e) => toast(`Couldn't open the ride (${e.message})`, 5000));
  }

  window.__plan = S; // for debugging
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  start();
})();
