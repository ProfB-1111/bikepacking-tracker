/**
 * profile.js — elevation profile under the map.
 *
 * Route mode (main routes carry elevation): the whole planned route's
 * profile, each ridden day overlaid in its colour, the bike at the latest
 * position. Ridden mode (no route elevation): the ride's own GPS
 * elevations against distance ridden, coloured by day.
 *
 * The profile follows the map: after every pan or zoom it shows just the
 * stretch of route (or ride) inside the map view, so focusing a day or
 * zooming in narrows it automatically. Tap it for details: the nearest GPS
 * ping's popup, or a marker on the map at that point of the route.
 */
{
  const M = { l: 48, r: 12, t: 14, b: 22 };
  const NEAR_PING_M = 1500;
  const P = { mode: null, rpts: [], pings: [], days: [], full: null, range: null, cross: null, crossMarker: null, listening: false };

  const $ = (id) => document.getElementById(id);
  const fmt = (n) => (Math.round(n) || 0).toLocaleString("en-US");

  // ---------- data ----------

  function build() {
    const days = window.tracker.days || [];
    const route = days.route;
    P.days = days;
    P.rpts = [];
    if (route) {
      route.lines.forEach((l) =>
        l.coords.forEach((c, i) => {
          if (Number.isFinite(c[2])) P.rpts.push({ m: l.offset + l.cum[i], e: c[2], c });
        }),
      );
    }
    P.pings = sortedTrackFeatures(window.tracker.trackData?.features || []).filter((f) => Number.isFinite(f.properties.elevation));
    const rideEnd = P.pings.length ? Math.max(...P.pings.map((f) => f.properties.rideMeters || 0)) : 0;

    if (P.rpts.length > 1 && route.totalM > 0) {
      P.mode = "route";
      P.full = [0, route.totalM];
    } else if (P.pings.length > 1 && rideEnd > 0) {
      P.mode = "ridden";
      P.full = [0, rideEnd];
    } else {
      P.mode = null;
    }

    const panel = $("profile");
    panel.hidden = !P.mode;
    if (!P.mode) return;

    P.overlays = days.map((d) => ({ day: d, runs: P.mode === "route" ? routeRuns(d) : riddenRuns(d) }));
    $("profile-foot").textContent =
      P.mode === "route"
        ? "Planned route, with each ridden day in its colour. Tap for details. Elevation: route files or Copernicus DEM via Open-Meteo."
        : "Elevation from the GPS pings, by day. Tap for details.";
    P.cross = null;
    if (!P.listening && window.tracker.map) {
      window.tracker.map.addListener("idle", () => { P.range = rangeFromMap() || P.full; draw(); });
      P.listening = true;
    }
    P.range = rangeFromMap() || P.full;
    draw();
  }

  // Route mode: the planned-route points inside each stretch ridden that day.
  function routeRuns(day) {
    const ranges = (day.ranges || []).slice().sort((a, b) => a.from - b.from);
    const merged = [];
    ranges.forEach((r) => {
      const last = merged[merged.length - 1];
      if (last && r.from <= last.to + 50) last.to = Math.max(last.to, r.to);
      else merged.push({ ...r });
    });
    return merged.map((r) => P.rpts.slice(lowerBound(r.from), lowerBound(r.to) + 1)).filter((run) => run.length > 1);
  }

  // Ridden mode: the day's own pings, broken where tracking was off.
  function riddenRuns(day) {
    const runs = [];
    splitIntoTrackSegments(day.pings.filter((f) => Number.isFinite(f.properties.elevation))).forEach((seg) => {
      if (seg.length > 1) runs.push(seg.map((f) => ({ m: f.properties.rideMeters, e: f.properties.elevation, f })));
    });
    return runs;
  }

  function lowerBound(m) {
    let lo = 0, hi = P.rpts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (P.rpts[mid].m < m) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function routeEleAt(m) {
    const i = lowerBound(m);
    const b = P.rpts[i], a = P.rpts[Math.max(0, i - 1)];
    if (!a || !b) return null;
    if (b.m === a.m) return b.e;
    return a.e + (b.e - a.e) * Math.max(0, Math.min(1, (m - a.m) / (b.m - a.m)));
  }

  // Stretch of the profile inside the map view.
  function rangeFromMap() {
    const bounds = window.tracker.map?.getBounds?.();
    if (!bounds || !P.mode) return null;
    let lo = Infinity, hi = -Infinity;
    const take = (lat, lng, m) => {
      if (m != null && bounds.contains({ lat, lng })) { lo = Math.min(lo, m); hi = Math.max(hi, m); }
    };
    if (P.mode === "route") P.rpts.forEach((p) => take(p.c[1], p.c[0], p.m));
    else P.pings.forEach((f) => take(f.geometry.coordinates[1], f.geometry.coordinates[0], f.properties.rideMeters));
    if (!(hi > lo)) return null;
    const pad = Math.max((hi - lo) * 0.03, 200);
    return [Math.max(P.full[0], lo - pad), Math.min(P.full[1], hi + pad)];
  }

  // ---------- drawing ----------

  function draw() {
    const svg = $("profile-svg");
    if (!P.mode || !svg || $("profile").hidden) return;
    const W = svg.clientWidth || 600, H = svg.clientHeight || 140;
    const [x0, x1] = P.range;
    const focus = window.tracker.currentDayKey;

    const inView = (p) => p.m >= x0 && p.m <= x1;
    const base = P.mode === "route" ? P.rpts : P.pings.map((f) => ({ m: f.properties.rideMeters, e: f.properties.elevation }));
    let visible = base.filter(inView);
    if (visible.length < 2) visible = base;
    const es = visible.map((p) => p.e);
    let e0 = Math.min(...es), e1 = Math.max(...es);
    const pad = Math.max(20, (e1 - e0) * 0.12);
    e0 -= pad; e1 += pad;

    const X = (m) => M.l + ((m - x0) / (x1 - x0)) * (W - M.l - M.r);
    const Y = (e) => M.t + (1 - (e - e0) / (e1 - e0)) * (H - M.t - M.b);
    const thin = (pts) => {
      const step = Math.max(1, Math.floor(pts.length / (W * 1.5)));
      return pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    };
    const pathOf = (pts) => thin(pts).map((p, i) => `${i ? "L" : "M"}${X(p.m).toFixed(1)},${Y(p.e).toFixed(1)}`).join("");

    let out = "";
    // axes
    const eStep = niceStep(Units.elev(e1) - Units.elev(e0), 3);
    for (let v = Math.ceil(Units.elev(e0) / eStep) * eStep; v <= Units.elev(e1); v += eStep) {
      const y = Y(Units.metric ? v : v / 3.28084);
      out += `<line x1="${M.l}" x2="${W - M.r}" y1="${y}" y2="${y}" class="pf-grid"/><text x="${M.l - 6}" y="${y + 4}" text-anchor="end" class="pf-axis">${fmt(v)}</text>`;
    }
    out += `<text x="4" y="${M.t - 3}" class="pf-axis">${Units.elevUnit()}</text>`;
    const d0 = Units.dist(x0), d1 = Units.dist(x1);
    const dStep = niceStep(d1 - d0, Math.max(3, Math.floor(W / 110)));
    for (let v = Math.ceil(d0 / dStep) * dStep; v <= d1; v += dStep) {
      const m = Units.metric ? v * 1000 : v * 1609.344;
      out += `<text x="${X(m)}" y="${H - 6}" text-anchor="middle" class="pf-axis">${fmt(v)}</text>`;
    }
    out += `<text x="${W - M.r}" y="${H - 6}" text-anchor="end" class="pf-axis">${Units.distUnit()}</text>`;

    out += `<clipPath id="pf-clip"><rect x="${M.l}" y="0" width="${W - M.l - M.r}" height="${H}"/></clipPath><g clip-path="url(#pf-clip)">`;

    // planned route (route mode) or faint whole-ride shape (ridden mode)
    const viewPts = base.filter((p) => p.m >= x0 - (x1 - x0) * 0.05 && p.m <= x1 + (x1 - x0) * 0.05);
    if (viewPts.length > 1) {
      const line = pathOf(viewPts);
      const th = thin(viewPts);
      const area = `${line}L${X(th[th.length - 1].m).toFixed(1)},${H - M.b}L${X(th[0].m).toFixed(1)},${H - M.b}Z`;
      const c = P.mode === "route" ? Geo.ROUTE_COLORS.main : "#9aa4a8";
      out += `<path d="${area}" fill="${c}" fill-opacity="0.18"/>`;
      if (P.mode === "route") out += `<path d="${line}" fill="none" stroke="${c}" stroke-width="1.5" stroke-opacity="0.9"/>`;
    }

    // ridden days
    P.overlays.forEach(({ day, runs }) => {
      const faded = focus && day.key !== focus;
      runs.forEach((run) => {
        const pts = run.filter((p) => p.m >= x0 - (x1 - x0) * 0.05 && p.m <= x1 + (x1 - x0) * 0.05);
        if (pts.length < 2) return;
        out += `<path d="${pathOf(pts)}" fill="none" stroke="${day.color}" stroke-width="${day.key === focus ? 4 : 3}" stroke-linejoin="round" stroke-opacity="${faded ? 0.3 : 1}"/>`;
      });
    });

    // bike at the latest position
    const last = sortedTrackFeatures(window.tracker.trackData?.features || []).at(-1);
    if (last) {
      const m = P.mode === "route" ? last.properties.routeMeters : last.properties.rideMeters;
      const e = P.mode === "route" ? (m != null ? routeEleAt(m) : null) : last.properties.elevation;
      if (m != null && e != null && m >= x0 && m <= x1) {
        out += `<circle cx="${X(m)}" cy="${Y(e)}" r="6" fill="#ff6a00" stroke="#fff" stroke-width="2"/>`;
      }
    }

    // crosshair
    if (P.cross && P.cross.m >= x0 && P.cross.m <= x1) {
      const cx = X(P.cross.m), cy = Y(P.cross.e);
      out += `<line x1="${cx}" x2="${cx}" y1="${M.t}" y2="${H - M.b}" class="pf-cross"/><circle cx="${cx}" cy="${cy}" r="4.5" fill="#fff" stroke="#14181a" stroke-width="1.5"/>`;
    }
    out += "</g>";
    if (P.cross && P.cross.m >= x0 && P.cross.m <= x1) {
      const cx = X(P.cross.m);
      const where = P.mode === "route" ? "along route" : "ridden";
      const label = `${Units.dist(P.cross.m).toFixed(1)} ${Units.distUnit()} ${where} · ${Units.fmtElev(P.cross.e)}`;
      const right = cx > W - 150;
      out += `<text x="${right ? cx - 6 : cx + 6}" y="${M.t + 10}" text-anchor="${right ? "end" : "start"}" class="pf-label">${label}</text>`;
    }

    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.innerHTML = out;
    P.X = X;
    P.scale = { x0, x1, W };

    // stats for what's in view
    let up = 0, down = 0;
    const sv = visible;
    for (let i = 1; i < sv.length; i++) {
      const d = sv[i].e - sv[i - 1].e;
      if (d > 0) up += d; else down -= d;
    }
    $("profile-title").textContent = P.mode === "route" ? "Elevation · planned route" : "Elevation · as ridden";
    $("profile-stats").textContent = `In view: ${Units.fmtDist(x1 - x0)} · ↑ ${Units.fmtElev(up)} · ↓ ${Units.fmtElev(down)}`;
  }

  function niceStep(range, target) {
    const raw = Math.max(range, 1e-6) / target;
    const mag = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) || 10 * mag;
  }

  // ---------- interaction ----------

  function pick(ev) {
    if (!P.mode || !P.scale) return;
    const svg = $("profile-svg");
    const rect = svg.getBoundingClientRect();
    const { x0, x1, W } = P.scale;
    const m = x0 + ((ev.clientX - rect.left - M.l) / (W - M.l - M.r)) * (x1 - x0);

    // Nearest GPS ping (on the route, in route mode) → its popup.
    let best = null;
    P.pings.forEach((f) => {
      const pm = P.mode === "route" ? f.properties.routeMeters : f.properties.rideMeters;
      if (pm == null) return;
      const d = Math.abs(pm - m);
      if (!best || d < best.d) best = { f, d };
    });
    const tol = P.mode === "route" ? NEAR_PING_M : Infinity;
    if (best && best.d <= Math.max(tol, (x1 - x0) * 0.01)) {
      window.showPingInfo(best.f);
      return;
    }
    // Otherwise: a marker on the map at that point of the planned route.
    const p = P.rpts[Math.min(lowerBound(m), P.rpts.length - 1)];
    if (!p) return;
    window.closePingInfo?.();
    P.cross = { m: p.m, e: p.e };
    placeCrossMarker(p.c);
    draw();
  }

  function placeCrossMarker(c) {
    if (!P.crossMarker) {
      P.crossMarker = new google.maps.Marker({
        map: window.tracker.map,
        zIndex: 25,
        clickable: false,
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 6, fillColor: "#ffffff", fillOpacity: 1, strokeColor: "#14181a", strokeWeight: 2 },
      });
    }
    P.crossMarker.setPosition({ lat: c[1], lng: c[0] });
    P.crossMarker.setMap(window.tracker.map);
  }

  function markPing(f) {
    if (!P.mode) return;
    const m = P.mode === "route" ? f.properties.routeMeters : f.properties.rideMeters;
    if (P.crossMarker) P.crossMarker.setMap(null);
    if (m == null) { P.cross = null; draw(); return; }
    const e = P.mode === "route" ? routeEleAt(m) : f.properties.elevation;
    P.cross = { m, e };
    draw();
  }

  window.Profile = { markPing };

  document.addEventListener("DOMContentLoaded", () => {
    const svg = $("profile-svg");
    if (!svg) return;
    svg.addEventListener("click", pick);
    new ResizeObserver(() => draw()).observe(svg);
  });
  document.addEventListener("tracker:days-drawn", build);
  document.addEventListener("tracker:day-selected", () => { P.cross = null; if (P.crossMarker) P.crossMarker.setMap(null); draw(); });
  document.addEventListener("tracker:units-changed", draw);
}
