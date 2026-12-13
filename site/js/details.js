/**
 * details.js — what a viewer sees when they look closer at a day.
 *
 *  • Tapping a GPS dot opens a popup: time, elevation, speed + heading,
 *    miles ridden today and so far, stop notes and any device message.
 *  • A focused day gets an elevation profile in the sidebar; tapping the
 *    profile picks the nearest ping (popup + marker), and tapping a dot
 *    marks its place on the profile.
 *
 * Units are feet and miles for the audience; Garmin reports metres and km/h.
 */
{
  const FT_PER_M = 3.28084;
  const MI_PER_KM = 0.621371;
  const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

  let pingWindow = null;
  let profile = null; // { day, pts:[{f, x, y}], selected }

  const fmtNum = (n) => (Math.round(n) || 0).toLocaleString("en-US"); // || 0 turns -0 into 0
  const mi = (m) => (m / 1609.344).toFixed(1);

  function heading(deg) {
    return COMPASS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
  }

  function noteFor(f, day) {
    const ev = f.properties.event || "";
    const isLast = day.pings[day.pings.length - 1] === f;
    if (/turned off/i.test(ev)) return isLast ? "Stopped here for the day" : "Tracking paused here";
    if (/turned on/i.test(ev)) return "Started riding here";
    return "";
  }

  function pingContent(f, day) {
    const p = f.properties;
    const t = Date.parse(p.timestamp);
    const wrap = document.createElement("div");
    wrap.className = "ping-info";

    const head = document.createElement("div");
    head.className = "ping-head";
    head.style.setProperty("--day", day.color);
    head.textContent = `${Geo.clock(t, p.tz)} ${Geo.tzLabel(t, p.tz)} · ${dayLabel(day.key)}`;
    wrap.appendChild(head);

    const rows = [];
    if (Number.isFinite(p.elevation)) rows.push(["Elevation", `${fmtNum(p.elevation * FT_PER_M)} ft`]);
    if (Number.isFinite(p.velocity)) {
      const mph = p.velocity * MI_PER_KM;
      rows.push(["Speed", mph < 0.5 ? "Stopped" : `${mph.toFixed(1)} mph${Number.isFinite(p.course) ? ` heading ${heading(p.course)}` : ""}`]);
    }
    if (Number.isFinite(p.dayMeters)) rows.push(["Today", `mile ${mi(p.dayMeters)}`]);
    if (Number.isFinite(p.rideMeters)) rows.push(["Ridden so far", `${mi(p.rideMeters)} mi`]);
    const dl = document.createElement("dl");
    rows.forEach(([k, v]) => {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      dl.append(dt, dd);
    });
    wrap.appendChild(dl);

    const note = noteFor(f, day);
    if (note) {
      const n = document.createElement("p");
      n.className = "ping-note";
      n.textContent = note;
      wrap.appendChild(n);
    }
    if (p.text) {
      const m = document.createElement("p");
      m.className = "ping-msg";
      m.textContent = `“${p.text}”`;
      wrap.appendChild(m);
    }
    return wrap;
  }

  // Opens the popup for a ping; called from dots (day-view.js) and the profile.
  window.showPingInfo = function (f, day) {
    const marker = window.tracker.dotByFeature?.get(f);
    if (!pingWindow) pingWindow = new google.maps.InfoWindow({ maxWidth: 260 });
    pingWindow.setContent(pingContent(f, day));
    if (marker) pingWindow.open({ map: window.tracker.map, anchor: marker });
    else {
      pingWindow.setPosition({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] });
      pingWindow.open({ map: window.tracker.map });
    }
    markProfile(f);
  };

  // ---------- elevation profile ----------

  function renderProfile() {
    const panel = document.getElementById("elevation-panel");
    const key = window.tracker.currentDayKey;
    const day = key && (window.tracker.days || []).find((d) => d.key === key);
    const pts = (day?.pings || [])
      .filter((f) => Number.isFinite(f.properties.elevation) && Number.isFinite(f.properties.dayMeters))
      .map((f) => ({ f, x: f.properties.dayMeters / 1609.344, y: f.properties.elevation * FT_PER_M }));
    if (pingWindow) pingWindow.close();
    if (!day || pts.length < 2) {
      panel.hidden = true;
      profile = null;
      return;
    }
    panel.hidden = false;
    profile = { day, pts, selected: null };
    document.getElementById("elev-title").textContent = `Elevation · ${dayLabel(day.key)}`;

    let gain = 0, loss = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i].y - pts[i - 1].y;
      if (d > 0) gain += d; else loss -= d;
    }
    const ys = pts.map((p) => p.y);
    document.getElementById("elev-stats").textContent =
      `↑ ${fmtNum(gain)} ft · ↓ ${fmtNum(loss)} ft · high ${fmtNum(Math.max(...ys))} ft · low ${fmtNum(Math.min(...ys))} ft`;
    drawProfile();
  }

  function drawProfile() {
    const svg = document.getElementById("elev-svg");
    if (!profile || !svg) return;
    const { pts, day, selected } = profile;
    const W = svg.clientWidth || 300, H = svg.clientHeight || 150;
    const m = { l: 44, r: 10, t: 10, b: 22 };
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x1 = Math.max(...xs, 0.1);
    let y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = Math.max(50, (y1 - y0) * 0.1);
    y0 -= pad; y1 += pad;
    const X = (x) => m.l + (x / x1) * (W - m.l - m.r);
    const Y = (y) => m.t + (1 - (y - y0) / (y1 - y0)) * (H - m.t - m.b);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
    const area = `${line}L${X(pts[pts.length - 1].x).toFixed(1)},${H - m.b}L${X(pts[0].x).toFixed(1)},${H - m.b}Z`;
    const step = niceStep(y1 - y0);
    let grid = "";
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) {
      grid += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" class="elev-grid"/>` +
        `<text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end" class="elev-axis">${fmtNum(v)}</text>`;
    }
    const xStep = niceStep(x1, 4);
    let xt = "";
    for (let v = 0; v <= x1 + 1e-9; v += xStep) {
      xt += `<text x="${X(v)}" y="${H - 6}" text-anchor="middle" class="elev-axis">${Math.round(v * 10) / 10}</text>`;
    }
    let mark = "";
    if (selected) {
      const sx = X(selected.x), sy = Y(selected.y);
      mark = `<line x1="${sx}" x2="${sx}" y1="${m.t}" y2="${H - m.b}" class="elev-mark"/>` +
        `<circle cx="${sx}" cy="${sy}" r="5" fill="${day.color}" stroke="#fff" stroke-width="2"/>`;
    }
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.innerHTML =
      grid + xt +
      `<text x="${W - m.r}" y="${H - 6}" text-anchor="end" class="elev-axis">mi</text>` +
      `<text x="6" y="${m.t + 4}" class="elev-axis">ft</text>` +
      `<path d="${area}" fill="${day.color}" fill-opacity="0.22"/>` +
      `<path d="${line}" fill="none" stroke="${day.color}" stroke-width="2.5" stroke-linejoin="round"/>` +
      mark;
    profile.X = X;
  }

  function niceStep(range, target = 3) {
    const raw = range / target;
    const mag = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) || 10 * mag;
  }

  function markProfile(f) {
    if (!profile) return;
    profile.selected = profile.pts.find((p) => p.f === f) || null;
    drawProfile();
  }

  // Tap or drag on the profile → nearest ping.
  function pickFromProfile(ev) {
    if (!profile?.X) return;
    const svg = document.getElementById("elev-svg");
    const rect = svg.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    let best = profile.pts[0], bestD = Infinity;
    profile.pts.forEach((p) => {
      const d = Math.abs(profile.X(p.x) - px);
      if (d < bestD) { bestD = d; best = p; }
    });
    window.showPingInfo(best.f, profile.day);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const svg = document.getElementById("elev-svg");
    if (!svg) return;
    svg.addEventListener("click", pickFromProfile);
    new ResizeObserver(drawProfile).observe(svg);
  });

  document.addEventListener("tracker:day-selected", renderProfile);
  document.addEventListener("tracker:days-drawn", renderProfile);
}
