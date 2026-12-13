/**
 * progress.js — turns GPS pings into per-day progress along the planned route.
 *
 *   Progress.build(pings, mainRoutes, splitSegments) → days[]
 *     pings:         sorted GeoJSON Point features with properties.timestamp + tz
 *     mainRoutes:    GeoJSON features (LineString / MultiLineString) of main routes
 *     splitSegments: fn(sortedPings) → arrays of pings with no gap/tracking-off break
 *
 *   day = { key, color, pings[], paths[{coords:[[lon,lat]…], onRoute}], meters,
 *           ranges[{from, to}] }   ← stretches of the planned route ridden that day,
 *                                    in metres along the whole planned route
 *   days.route = { lines[{coords, cum, offset}], totalM }  main routes chained
 *                start→finish (files drawn backwards are reversed)
 *   Each ping also gets properties.rideMeters / dayMeters (distance actually
 *   ridden so far: whole ride / today) and routeMeters (position along the
 *   planned route, or null when off it).
 *
 * Each pair of consecutive pings is drawn along the planned route when both
 * pings sit on the same main route and the distance along it is plausible;
 * otherwise as a straight line (detours, towns, off-route riding). Distance
 * per day comes from the same pieces, so on-route miles follow the roads.
 */
(function () {
  const ON_ROUTE_M = 500;      // ping within this of a main route counts as on it
  const DETOUR_FACTOR = 2.5;   // route distance may be ≤ 2.5× straight distance + 1 km
  const DETOUR_SLACK_M = 1000;

  // Picked to stand out on terrain maps (tans, greens, greys) and from the
  // blue planned route; every day line also gets a white casing. Seven, so
  // a colour repeats only after a week and neighbouring days always differ
  // (including the wrap from the last colour back to the first).
  const DAY_COLORS = ["#e6194b", "#7b2ff7", "#ff6d00", "#009e8e", "#d6007c", "#3d2b8f", "#ff9f00"];

  function build(pings, mainRoutes, splitSegments) {
    let lines = prepareLines(mainRoutes);
    const proj = projection(lines, pings);
    lines.forEach((l) => (l.xy = l.coords.map(proj)));
    lines = chainOrder(lines);
    let offset = 0;
    lines.forEach((l) => {
      l.cum = [0];
      for (let i = 1; i < l.xy.length; i++) l.cum.push(l.cum[i - 1] + dist(l.xy[i - 1], l.xy[i]));
      l.offset = offset;
      offset += l.cum[l.cum.length - 1];
    });

    const snaps = new Map();
    pings.forEach((p) => snaps.set(p, snap(proj(p.geometry.coordinates), lines)));

    const byKey = new Map();
    const dayOf = (p) => Geo.dateKey(Date.parse(p.properties.timestamp), p.properties.tz);
    const getDay = (key) => {
      if (!byKey.has(key)) byKey.set(key, { key, pings: [], pieces: [], meters: 0, ranges: [] });
      return byKey.get(key);
    };
    pings.forEach((p) => getDay(dayOf(p)).pings.push(p));

    // Distance ridden so far at each ping. Nothing is added across a break
    // (gap or tracking off), so driving between rides isn't counted.
    const rideM = new Map();
    let running = 0;
    splitSegments(pings).forEach((seg) => {
      rideM.set(seg[0], running);
      for (let i = 1; i < seg.length; i++) {
        const a = seg[i - 1], b = seg[i];
        const day = getDay(dayOf(b)); // a pair crossing midnight counts for the later day
        const sa = snaps.get(a), sb = snaps.get(b);
        const straight = dist(proj(a.geometry.coordinates), proj(b.geometry.coordinates));
        const onA = sa && sa.d <= ON_ROUTE_M, onB = sb && sb.d <= ON_ROUTE_M;
        if (onA && onB && sa.li === sb.li) {
          const line = lines[sa.li];
          const along = Math.abs(line.cum[sb.vi] - line.cum[sa.vi]);
          if (along <= DETOUR_FACTOR * straight + DETOUR_SLACK_M) {
            const coords = sa.vi <= sb.vi
              ? line.coords.slice(sa.vi, sb.vi + 1)
              : line.coords.slice(sb.vi, sa.vi + 1).reverse();
            day.pieces.push({ coords: coords.length > 1 ? coords : [coords[0], coords[0]], onRoute: true });
            day.ranges.push({
              from: line.offset + Math.min(line.cum[sa.vi], line.cum[sb.vi]),
              to: line.offset + Math.max(line.cum[sa.vi], line.cum[sb.vi]),
            });
            day.meters += along;
            running += along;
            rideM.set(b, running);
            continue;
          }
        }
        // Off route: join the pings, using the snapped point for an on-route end
        // so the line meets the coloured route without a gap.
        const pa = onA ? lines[sa.li].coords[sa.vi] : a.geometry.coordinates;
        const pb = onB ? lines[sb.li].coords[sb.vi] : b.geometry.coordinates;
        day.pieces.push({ coords: [pa, pb], onRoute: false });
        day.meters += straight;
        running += straight;
        rideM.set(b, running);
      }
    });

    // Per ping: rideMeters (ridden so far) and dayMeters (ridden so far today,
    // measured from the last ping before the day began, matching day.meters).
    pings.forEach((p) => {
      p.properties.rideMeters = rideM.get(p) ?? 0;
      const sn = snaps.get(p);
      p.properties.routeMeters = sn && sn.d <= ON_ROUTE_M ? lines[sn.li].offset + lines[sn.li].cum[sn.vi] : null;
    });
    const firstIndex = new Map();
    pings.forEach((p, i) => { const k = dayOf(p); if (!firstIndex.has(k)) firstIndex.set(k, i); });
    pings.forEach((p) => {
      const i0 = firstIndex.get(dayOf(p));
      const base = i0 > 0 ? pings[i0 - 1].properties.rideMeters : pings[i0].properties.rideMeters;
      p.properties.dayMeters = Math.max(0, p.properties.rideMeters - base);
    });

    const days = [...byKey.values()].sort((x, y) => x.key.localeCompare(y.key));
    days.forEach((d, i) => {
      d.color = DAY_COLORS[i % DAY_COLORS.length];
      d.paths = mergePieces(d.pieces);
      delete d.pieces;
    });
    days.route = { lines: lines.map(({ coords, cum, offset }) => ({ coords, cum, offset })), totalM: offset };
    return days;
  }

  // Orders the main-route lines start→finish: the route's start is the line
  // end farthest from every other line's ends; then each next line is the one
  // with an end nearest the current finish, reversed if drawn the other way.
  function chainOrder(lines) {
    if (lines.length < 2) return lines;
    const ends = (l) => [l.xy[0], l.xy[l.xy.length - 1]];
    const reverse = (l) => ({ coords: l.coords.slice().reverse(), xy: l.xy.slice().reverse() });
    let start = null;
    lines.forEach((l, i) => {
      ends(l).forEach((pt, which) => {
        let near = Infinity;
        lines.forEach((o, j) => { if (j !== i) ends(o).forEach((q) => (near = Math.min(near, dist(pt, q)))); });
        if (!start || near > start.near) start = { i, which, near };
      });
    });
    const rest = lines.slice();
    let cur = rest.splice(start.i, 1)[0];
    if (start.which === 1) cur = reverse(cur);
    const out = [cur];
    while (rest.length) {
      const tip = cur.xy[cur.xy.length - 1];
      let best = null;
      rest.forEach((l, i) => ends(l).forEach((q, which) => {
        const d = dist(tip, q);
        if (!best || d < best.d) best = { i, which, d };
      }));
      cur = rest.splice(best.i, 1)[0];
      if (best.which === 1) cur = reverse(cur);
      out.push(cur);
    }
    return out;
  }

  // Joins pieces that continue each other into longer polylines (fewer map objects).
  function mergePieces(pieces) {
    const paths = [];
    pieces.forEach((p) => {
      const last = paths[paths.length - 1];
      const end = last && last.coords[last.coords.length - 1];
      if (last && last.onRoute === p.onRoute && end[0] === p.coords[0][0] && end[1] === p.coords[0][1]) {
        last.coords.push(...p.coords.slice(1));
      } else {
        paths.push({ coords: p.coords.slice(), onRoute: p.onRoute });
      }
    });
    return paths;
  }

  function prepareLines(features) {
    const lines = [];
    (features || []).forEach((f) => {
      const g = f.geometry || {};
      if (g.type === "LineString") lines.push({ coords: g.coordinates });
      if (g.type === "MultiLineString") g.coordinates.forEach((c) => lines.push({ coords: c }));
    });
    return lines.filter((l) => l.coords.length > 1);
  }

  // Local flat projection in metres, centred on the data.
  function projection(lines, pings) {
    let sum = 0, n = 0;
    pings.forEach((p) => { sum += p.geometry.coordinates[1]; n++; });
    if (!n) lines.forEach((l) => { sum += l.coords[0][1]; n++; });
    const lat0 = ((n ? sum / n : 0) * Math.PI) / 180;
    const kx = 111320 * Math.cos(lat0), ky = 110540;
    return (c) => [c[0] * kx, c[1] * ky];
  }

  function snap(xy, lines) {
    let best = null;
    lines.forEach((l, li) => {
      const pts = l.xy;
      for (let vi = 0; vi < pts.length; vi++) {
        const dx = pts[vi][0] - xy[0], dy = pts[vi][1] - xy[1];
        const d2 = dx * dx + dy * dy;
        if (!best || d2 < best.d2) best = { li, vi, d2 };
      }
    });
    if (best) best.d = Math.sqrt(best.d2);
    return best;
  }

  function dist(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  window.Progress = { build, DAY_COLORS };
})();
