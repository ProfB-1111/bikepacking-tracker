/**
 * admin.js — ride admin page (site/admin.html). Phone first.
 *
 * Talks to the backend Worker with the admin password. Route and status
 * changes save immediately; name, date, photo folder and note use Save.
 * Route files are parsed and simplified here (geo.js) before upload.
 */
{
  const DRIVE_API_KEY = "AIzaSyCOU64_AaprtMZFe5j8HQ-tC6I5l0wVYk8";
  const LEGACY_DRIVE_FOLDER_ID = "1NMc7sxZqDqDuoXaF3DTgRtlBxaQuodTe";
  const $ = (id) => document.getElementById(id);

  const state = { api: "", pw: "", rides: [], ride: null, legacy: [], dirty: false };

  // ---------- storage (best effort) ----------
  const store = {
    get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };

  // ---------- API ----------
  async function api(method, path, body, query) {
    const url = `${state.api}${path}${query ? "?" + new URLSearchParams(query) : ""}`;
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${state.pw}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
    return data;
  }

  function toast(msg, bad) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.toggle("bad", !!bad);
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (t.hidden = true), bad ? 6000 : 2500);
  }

  function show(view) {
    ["login", "list", "ride"].forEach((v) => ($(`view-${v}`).hidden = v !== view));
    $("savebar").hidden = view !== "ride";
    window.scrollTo(0, 0);
  }

  async function busy(btn, fn) {
    const old = btn && btn.textContent;
    if (btn) { btn.disabled = true; btn.textContent = "Working…"; }
    try { return await fn(); }
    catch (e) { toast(e.message, true); }
    finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
  }

  // ---------- helpers ----------
  function statusOf(r) {
    if (r.archived) return "archived";
    if (r.startUtc && Date.parse(r.startUtc) <= Date.now()) return "live";
    return "planned";
  }
  const STATUS_NAME = { live: "Live", planned: "Planned", archived: "Archived" };

  function pill(status) {
    const s = document.createElement("span");
    s.className = `pill ${status}`;
    s.textContent = STATUS_NAME[status];
    return s;
  }

  function folderIdFrom(text) {
    const t = (text || "").trim();
    if (!t) return "";
    const m = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(t) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(t);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{10,80}$/.test(t) ? t : null;
  }

  function folderLink(id) {
    return id ? `https://drive.google.com/drive/folders/${id}` : "";
  }

  // Timezone for the ride's start: the main route's first point.
  function rideTimezone(ride) {
    const main = (ride.routes || []).find((r) => r.role === "main") || (ride.routes || [])[0];
    if (main?.firstPoint) return { tz: Geo.tzAt(main.firstPoint[0], main.firstPoint[1]), fromRoute: true };
    return { tz: Intl.DateTimeFormat().resolvedOptions().timeZone, fromRoute: false };
  }

  function startUtcFor(dateStr, ride) {
    if (!dateStr) return null;
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Date(Geo.zonedToUtc([y, m, d, 0, 0, 0], rideTimezone(ride).tz)).toISOString();
  }

  function fmtDate(utc, tz) {
    if (!utc) return "no start date";
    return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date(utc));
  }

  // ---------- sign in ----------
  async function boot() {
    let config = {};
    try { config = await (await fetch("../data/trips.json", { cache: "no-store" })).json(); } catch (e) { /* offline */ }
    state.legacy = config.trips || [];
    state.api = (store.get("admin.api") || config.feedProxy || "").replace(/\/$/, "");
    state.pw = store.get("admin.pw");
    $("login-url").value = state.api;
    if (state.api && state.pw) {
      try {
        await api("GET", "/admin/check");
        return openList();
      } catch (e) { $("login-msg").textContent = e.message; }
    }
    show("login");
  }

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    state.api = $("login-url").value.trim().replace(/\/$/, "");
    state.pw = $("login-pw").value;
    const msg = $("login-msg");
    msg.className = "hint";
    msg.textContent = "Checking…";
    try {
      await api("GET", "/admin/check");
      store.set("admin.api", state.api);
      store.set("admin.pw", state.pw);
      msg.textContent = "";
      openList();
    } catch (err) {
      msg.className = "hint bad";
      msg.textContent = err.message === "Failed to fetch" ? "Can't reach that address." : err.message;
    }
  });

  $("btn-logout").addEventListener("click", () => {
    store.del("admin.pw");
    state.pw = "";
    $("login-pw").value = "";
    show("login");
  });

  // ---------- ride list ----------
  async function openList() {
    show("list");
    location.hash = "";
    const cards = $("ride-cards");
    cards.textContent = "Loading…";
    try {
      state.rides = await api("GET", "/rides");
    } catch (e) {
      cards.textContent = e.message;
      return;
    }
    cards.textContent = "";
    if (!state.rides.length) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = "No rides yet. Tap New ride to plan one.";
      cards.appendChild(p);
    }
    state.rides.forEach((r) => {
      const status = statusOf(r);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "card";
      const b = document.createElement("b");
      b.textContent = r.name;
      b.appendChild(pill(status));
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = r.startDate ? `Starts ${r.startDate}` : "No start date yet";
      card.append(b, meta);
      card.addEventListener("click", () => openRide(r.id));
      cards.appendChild(card);
    });
    renderImport();
  }

  $("btn-new").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const ride = await api("POST", "/admin/rides", { name: "New ride" });
      await openRide(ride.id);
      $("f-name").select();
    }),
  );

  // One-time import of rides from the old static site (data/trips.json).
  function renderImport() {
    const box = $("import-box");
    box.textContent = "";
    const names = new Set(state.rides.map((r) => r.name));
    state.legacy
      .filter((t) => !names.has(t.name))
      .forEach((t) => {
        const card = document.createElement("div");
        card.className = "banner";
        card.style.marginTop = "14px";
        const p = document.createElement("p");
        p.style.margin = "0 0 10px";
        p.textContent = `"${t.name}" is on the old site. Import it with its route, GPS track and photos?`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = "Import ride";
        btn.addEventListener("click", () => busy(btn, () => importLegacy(t)));
        card.append(p, btn);
        box.appendChild(card);
      });
  }

  async function importLegacy(t) {
    const [route, track] = await Promise.all([
      fetch(`../data/${t.route.file}`).then((r) => r.json()),
      fetch(`../data/${t.track.file}`).then((r) => r.json()),
    ]);
    const lines = { type: "FeatureCollection", features: route.features.filter((f) => f.geometry.type !== "Point") };
    lines.features.forEach((f) => (f.geometry.coordinates = Geo.simplify(f.geometry.coordinates, 5)));
    const start = new Date(t.start);
    let ride = await api("POST", "/admin/rides", {
      name: t.name,
      note: t.note || "",
      photosFolderId: t.photosFolderId || LEGACY_DRIVE_FOLDER_ID,
    });
    ride = await api("PUT", `/admin/rides/${ride.id}/routes/main`, lines, { name: "Main route", role: "main" });
    const startDate = start.toISOString().slice(0, 10);
    ride = await api("PUT", `/admin/rides/${ride.id}`, { startDate, startUtc: startUtcFor(startDate, ride) });
    await api("PUT", `/admin/rides/${ride.id}/track`, track, { mode: "replace" });
    await api("POST", `/admin/rides/${ride.id}/archive`, { endUtc: t.end || new Date().toISOString() });
    toast(`Imported ${t.name}`);
    await openList();
  }

  // ---------- ride editor ----------
  async function openRide(id) {
    show("ride");
    location.hash = `ride=${id}`;
    $("ride-title").textContent = "Loading…";
    try {
      state.ride = await api("GET", `/rides/${encodeURIComponent(id)}`);
    } catch (e) {
      toast(e.message, true);
      return openList();
    }
    fillForm();
    renderRide();
    checkPhotos();
  }

  function fillForm() {
    const r = state.ride;
    $("f-name").value = r.name || "";
    $("f-start").value = r.startDate || "";
    $("f-photos").value = folderLink(r.photosFolderId);
    $("f-note").value = r.note || "";
    setDirty(false);
  }

  function renderRide() {
    const r = state.ride;
    r.status = statusOf(r);
    $("ride-title").textContent = r.name;
    renderBanner();
    renderStartHint();
    renderRoutes();
    renderSketch();
    renderStatusActions();
  }

  async function renderBanner() {
    const r = state.ride;
    const el = $("ride-banner");
    el.textContent = "";
    el.appendChild(pill(r.status));
    const text = document.createElement("span");
    text.style.marginLeft = "8px";
    const { tz } = rideTimezone(r);
    if (r.status === "planned") text.textContent = r.startUtc ? `Starts ${fmtDate(r.startUtc, tz)}` : "Set a start date to schedule it.";
    if (r.status === "archived") text.textContent = `${r.trackPoints ?? 0} GPS points stored`;
    if (r.status === "live") {
      text.textContent = "Checking Garmin…";
      fetch(`${state.api}/rides/${r.id}/track`, { cache: "no-store" })
        .then((res) => res.json())
        .then((track) => {
          const last = (track.features || []).at(-1);
          if (!last) return (text.textContent = "Live: no pings yet since the start date");
          const min = Math.round((Date.now() - Date.parse(last.properties.timestamp)) / 60000);
          const age = min < 60 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`;
          text.textContent = `Live: ${track.features.length} pings, last one ${age} ago`;
        })
        .catch(() => (text.textContent = "Live: couldn't reach Garmin right now"));
    }
    el.appendChild(text);
  }

  function renderStartHint() {
    const r = state.ride;
    const dateStr = $("f-start").value;
    const { tz, fromRoute } = rideTimezone(r);
    const hint = $("start-hint");
    if (!dateStr) {
      hint.textContent = "GPS pings are shown from midnight on this date.";
      return;
    }
    const utc = startUtcFor(dateStr, r);
    hint.textContent = `Pings count from midnight ${Geo.tzLabel(Date.parse(utc), tz)} (${tz}${fromRoute ? ", from the main route" : ", your phone's zone until a main route is added"}).`;
  }

  // ---------- form saving ----------
  function setDirty(d) {
    state.dirty = d;
    $("btn-save").disabled = !d;
    $("save-msg").textContent = d ? "Unsaved changes" : "All changes saved";
  }

  ["f-name", "f-start", "f-photos", "f-note"].forEach((id) =>
    $(id).addEventListener("input", () => {
      setDirty(true);
      if (id === "f-start") renderStartHint();
      if (id === "f-photos") checkPhotos();
    }),
  );

  $("btn-save").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const folder = folderIdFrom($("f-photos").value);
      if (folder === null) throw new Error("That doesn't look like a Drive folder link");
      const startDate = $("f-start").value || null;
      state.ride = await api("PUT", `/admin/rides/${state.ride.id}`, {
        name: $("f-name").value,
        startDate,
        startUtc: startUtcFor(startDate, state.ride),
        photosFolderId: folder,
        note: $("f-note").value,
      });
      setDirty(false);
      renderRide();
      toast("Saved");
    }),
  );

  window.addEventListener("beforeunload", (e) => {
    if (state.dirty) e.preventDefault();
  });

  // Keep startUtc right when the main route (and so the timezone) changes.
  async function resyncStart() {
    const r = state.ride;
    if (!r.startDate) return;
    const startUtc = startUtcFor(r.startDate, r);
    if (startUtc !== r.startUtc) state.ride = await api("PUT", `/admin/rides/${r.id}`, { startUtc });
  }

  // ---------- photos check ----------
  async function checkPhotos() {
    const hint = $("photos-hint");
    const id = folderIdFrom($("f-photos").value);
    hint.className = "hint";
    if (id === "") return (hint.textContent = 'Share the folder as "Anyone with the link: Viewer".');
    if (id === null) {
      hint.className = "hint bad";
      return (hint.textContent = "That doesn't look like a Drive folder link.");
    }
    hint.textContent = "Checking folder…";
    try {
      const params = new URLSearchParams({ q: `'${id}' in parents and mimeType contains 'image/' and trashed = false`, fields: "files(id)", pageSize: "1000", key: DRIVE_API_KEY });
      const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`);
      if (!res.ok) throw new Error();
      const n = (await res.json()).files.length;
      hint.className = "hint ok";
      hint.textContent = `Folder found: ${n}${n === 1000 ? "+" : ""} photo${n === 1 ? "" : "s"} visible to the public.`;
    } catch (e) {
      hint.className = "hint bad";
      hint.textContent = 'Can\'t read this folder. Check it\'s shared as "Anyone with the link: Viewer".';
    }
  }

  // ---------- routes ----------
  function renderRoutes() {
    const list = $("route-list");
    list.textContent = "";
    const routes = state.ride.routes || [];
    if (!routes.length) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = "No routes yet. The first one you add becomes the main route.";
      list.appendChild(p);
    }
    routes.forEach((r) => {
      const box = document.createElement("div");
      box.className = "route";

      const top = document.createElement("div");
      top.className = "route-top";
      const sw = document.createElement("span");
      sw.className = "swatch";
      sw.style.background = r.role === "main" ? "var(--main)" : "var(--alt)";
      if (r.visible === false) sw.style.opacity = "0.3";
      const name = document.createElement("input");
      name.type = "text";
      name.value = r.name;
      name.maxLength = 80;
      name.setAttribute("aria-label", "Route name");
      name.addEventListener("change", () => updateRoutes((x) => x.id === r.id && (x.name = name.value)));
      top.append(sw, name);

      const ctl = document.createElement("div");
      ctl.className = "route-ctl";
      const seg = document.createElement("div");
      seg.className = "seg";
      ["main", "alt"].forEach((role) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = role === "main" ? "Main" : "Alternate";
        b.className = r.role === role ? "on" : "";
        b.addEventListener("click", () => {
          if (r.role === role) return;
          updateRoutes((x) => {
            if (x.id === r.id) x.role = role;
            else if (role === "main" && x.role === "main") x.role = "alt";
          }, true);
        });
        seg.appendChild(b);
      });
      const sw2 = document.createElement("label");
      sw2.className = "switch";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = r.visible !== false;
      cb.addEventListener("change", () => updateRoutes((x) => x.id === r.id && (x.visible = cb.checked)));
      sw2.append(cb, document.createTextNode("Shown"));
      const del = document.createElement("button");
      del.type = "button";
      del.className = "danger small";
      del.textContent = "Remove";
      del.addEventListener("click", () => armThen(del, "Tap again to remove", () => removeRoute(r.id)));
      const pts = document.createElement("span");
      pts.className = "muted";
      pts.style.fontSize = "0.85rem";
      pts.textContent = `${(r.points || 0).toLocaleString()} pts`;
      ctl.append(seg, sw2, del, pts);

      box.append(top, ctl);
      list.appendChild(box);
    });
  }

  async function updateRoutes(mutate, roleChanged) {
    const routes = (state.ride.routes || []).map((r) => ({ ...r }));
    routes.forEach(mutate);
    await busy(null, async () => {
      state.ride = await api("PUT", `/admin/rides/${state.ride.id}`, { routes });
      if (roleChanged) await resyncStart();
      renderRide();
    });
  }

  async function removeRoute(rid) {
    await busy(null, async () => {
      state.ride = await api("DELETE", `/admin/rides/${state.ride.id}/routes/${rid}`);
      routeCache.delete(rid);
      await resyncStart();
      renderRide();
      toast("Route removed");
    });
  }

  $("route-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const msg = $("route-msg");
    msg.className = "hint";
    msg.textContent = `Reading ${file.name}…`;
    try {
      const geo = Geo.parseRoute(await file.text(), file.name);
      const pts = geo.features.reduce((s, f) => s + (f.geometry.type === "LineString" ? f.geometry.coordinates.length : 0), 0);
      msg.textContent = `Uploading ${pts.toLocaleString()} points…`;
      const rid = `r-${Date.now().toString(36)}`;
      const hasMain = (state.ride.routes || []).some((r) => r.role === "main");
      const name = file.name.replace(/\.(gpx|kml|geojson|json)$/i, "").replace(/[_-]+/g, " ").trim() || "Route";
      state.ride = await api("PUT", `/admin/rides/${state.ride.id}/routes/${rid}`, geo, { name, role: hasMain ? "alt" : "main" });
      routeCache.set(rid, geo);
      await resyncStart();
      renderRide();
      msg.className = "hint ok";
      msg.textContent = `Added "${name}" as ${hasMain ? "an alternate" : "the main route"}.`;
    } catch (err) {
      msg.className = "hint bad";
      msg.textContent = err.message;
    }
  });

  // ---------- route sketch (no map tiles: quick on a weak signal) ----------
  const routeCache = new Map();
  async function renderSketch() {
    const svg = $("sketch");
    const ride = state.ride;
    const routes = (ride.routes || []).filter((r) => r.visible !== false);
    svg.innerHTML = "";
    if (!routes.length) return;
    const datas = await Promise.all(
      routes.map(async (r) => {
        if (!routeCache.has(r.id)) {
          try {
            routeCache.set(r.id, await (await fetch(`${state.api}/rides/${ride.id}/routes/${r.id}?v=${r.version}`)).json());
          } catch (e) { routeCache.set(r.id, { features: [] }); }
        }
        return { role: r.role, geo: routeCache.get(r.id) };
      }),
    );
    if (state.ride !== ride) return;
    const lines = [];
    datas.forEach((d) =>
      (d.geo.features || []).forEach((f) => {
        const g = f.geometry;
        if (g.type === "LineString") lines.push({ role: d.role, c: g.coordinates });
        if (g.type === "MultiLineString") g.coordinates.forEach((c) => lines.push({ role: d.role, c }));
      }),
    );
    if (!lines.length) return;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    lines.forEach((l) => l.c.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }));
    const W = svg.clientWidth || 600, H = svg.clientHeight || 190, pad = 12;
    const kx = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
    const s = Math.min((W - 2 * pad) / Math.max((x1 - x0) * kx, 1e-6), (H - 2 * pad) / Math.max(y1 - y0, 1e-6));
    const ox = (W - (x1 - x0) * kx * s) / 2, oy = (H - (y1 - y0) * s) / 2;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const step = (c) => Math.max(1, Math.floor(c.length / 1500));
    const path = (c) => c.filter((_, i) => i % step(c) === 0 || i === c.length - 1)
      .map(([x, y], i) => `${i ? "L" : "M"}${(ox + (x - x0) * kx * s).toFixed(1)},${(oy + (y1 - y) * s).toFixed(1)}`).join("");
    lines
      .sort((a, b) => (a.role === "main") - (b.role === "main"))
      .forEach((l) => {
        const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("d", path(l.c));
        p.setAttribute("fill", "none");
        p.setAttribute("stroke", l.role === "main" ? "#3b82c4" : "#9cc3e6");
        p.setAttribute("stroke-width", l.role === "main" ? "3" : "2");
        p.setAttribute("stroke-linejoin", "round");
        svg.appendChild(p);
      });
  }

  // ---------- status ----------
  function renderStatusActions() {
    const r = state.ride;
    const box = $("status-actions");
    box.textContent = "";
    const add = (label, cls, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.textContent = label;
      b.addEventListener("click", () => fn(b));
      box.appendChild(b);
      return b;
    };
    if (r.status === "archived") {
      add("Reopen as live", "", (b) => busy(b, async () => {
        state.ride = await api("POST", `/admin/rides/${r.id}/unarchive`);
        renderRide();
        toast("Ride reopened");
      }));
    } else {
      const note = document.createElement("p");
      note.className = "hint";
      note.style.flexBasis = "100%";
      note.textContent = r.status === "live"
        ? "Archive when the ride is over: Garmin's pings are copied into storage and the ride moves to past rides."
        : "The ride goes live automatically at the start date.";
      box.appendChild(note);
      if (r.status === "live") {
        add("Archive ride", "", (b) => armThen(b, "Tap again to archive", () => busy(b, async () => {
          state.ride = await api("POST", `/admin/rides/${r.id}/archive`, {});
          renderRide();
          toast(`Archived with ${state.ride.trackPoints} GPS points`);
        })));
      }
    }
  }

  $("track-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const msg = $("track-msg");
    msg.className = "hint";
    try {
      if (!state.ride.archived) throw new Error("Archive the ride first; live rides read Garmin directly.");
      const geo = Geo.parseTrack(await file.text(), file.name);
      msg.textContent = `Merging ${geo.features.length} points…`;
      state.ride = await api("PUT", `/admin/rides/${state.ride.id}/track`, geo, { mode: "merge" });
      renderRide();
      msg.className = "hint ok";
      msg.textContent = `Done: the ride now has ${state.ride.trackPoints} GPS points.`;
    } catch (err) {
      msg.className = "hint bad";
      msg.textContent = err.message;
    }
  });

  $("btn-delete").addEventListener("click", (e) =>
    armThen(e.currentTarget, "Tap again to delete for good", () =>
      busy(e.currentTarget, async () => {
        await api("DELETE", `/admin/rides/${state.ride.id}`);
        toast("Ride deleted");
        state.ride = null;
        openList();
      }),
    ),
  );

  $("btn-back").addEventListener("click", () => {
    if (state.dirty && !$("btn-back").dataset.armed) {
      $("btn-back").dataset.armed = "1";
      $("btn-back").textContent = "‹ Leave without saving?";
      return setTimeout(() => { delete $("btn-back").dataset.armed; $("btn-back").textContent = "‹ All rides"; }, 4000);
    }
    delete $("btn-back").dataset.armed;
    $("btn-back").textContent = "‹ All rides";
    setDirty(false);
    openList();
  });

  // Two-tap confirm for anything destructive (dialogs don't work everywhere).
  function armThen(btn, armedText, fn) {
    if (btn.classList.contains("armed")) {
      btn.classList.remove("armed");
      clearTimeout(btn._t);
      btn.textContent = btn._label;
      return fn();
    }
    btn._label = btn.textContent;
    btn.classList.add("armed", "danger");
    btn.textContent = armedText;
    btn._t = setTimeout(() => {
      btn.classList.remove("armed");
      btn.textContent = btn._label;
    }, 4000);
  }

  // Open straight to a ride if the URL says so (#ride=<id>).
  window.addEventListener("hashchange", () => {
    const m = /^#ride=([a-z0-9-]+)$/.exec(location.hash);
    if (m && state.pw && (!state.ride || state.ride.id !== m[1])) openRide(m[1]);
  });

  const initialHash = location.hash;
  boot().then(() => {
    const m = /^#ride=([a-z0-9-]+)$/.exec(initialHash);
    if (m && state.pw && !$("view-list").hidden) openRide(m[1]);
  });
}
