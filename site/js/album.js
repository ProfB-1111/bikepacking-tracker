/**
 * album.js — photo album: the ride's photos and videos one at a time, large,
 * in time order (the selected day's, or the whole ride's). The map centres on
 * where each was taken, with a ring around its marker, and the elevation
 * profile marks the same spot. Step with the ‹ › buttons (or ← → keys).
 */
(function () {
  const S = { open: false, seq: [], i: 0, ring: null };
  const $ = (id) => document.getElementById(id);

  function open(photo) {
    S.seq = photoSequence();
    if (!S.seq.length) return;
    S.i = Math.max(0, photo ? S.seq.indexOf(photo) : 0);
    S.open = true;
    document.body.classList.add("album-mode");
    $("album").hidden = false;
    photoInfoWindow?.close();
    window.closePingInfo?.();
    show();
    window.scrollTo({ top: 0 });
  }

  function close() {
    S.open = false;
    document.body.classList.remove("album-mode");
    $("album").hidden = true;
    $("album-stage").textContent = ""; // stops a playing video
    S.ring?.setMap(null);
  }

  function show() {
    const p = S.seq[S.i];
    if (!p) return;
    const stage = $("album-stage");
    stage.textContent = "";
    const big = (p.thumbnailLink || "").replace(/=s\d+$/, "=s1600");
    if (p.video) {
      const v = document.createElement("video");
      v.src = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(p.id)}?alt=media&key=${DRIVE_API_KEY}`;
      v.poster = big;
      v.muted = true; // wind noise; unmute from the controls
      v.controls = true;
      v.playsInline = true;
      v.preload = "metadata";
      v.addEventListener("error", () => {
        const f = document.createElement("iframe");
        f.src = `https://drive.google.com/file/d/${encodeURIComponent(p.id)}/preview`;
        f.allow = "autoplay; fullscreen";
        f.allowFullscreen = true;
        f.title = p.name;
        v.replaceWith(f);
      }, { once: true });
      stage.appendChild(v);
    } else {
      const a = document.createElement("a");
      a.href = `https://drive.google.com/file/d/${encodeURIComponent(p.id)}/view`;
      a.target = "_blank";
      a.rel = "noopener";
      a.title = "Open full size";
      const img = document.createElement("img");
      img.src = big;
      img.alt = p.name;
      a.appendChild(img);
      stage.appendChild(a);
    }
    // Load the neighbours' pictures ahead of time.
    [S.seq[S.i - 1], S.seq[S.i + 1]].forEach((n) => { if (n && !n.video) new Image().src = (n.thumbnailLink || "").replace(/=s\d+$/, "=s1600"); });

    const dur = p.video && p.durationMs ? ` · ${fmtDuration(p.durationMs)}` : "";
    $("album-when").textContent = `${dayLabel(p.dayKey)} · ${photoTimeLabel(p)}${dur}${p.approximate ? " · approximate spot" : ""}`;
    $("album-count").textContent = `${S.i + 1} / ${S.seq.length}${window.tracker.currentDayKey ? " this day" : ""}`;
    $("album-prev").disabled = S.i === 0;
    $("album-next").disabled = S.i === S.seq.length - 1;

    // Map: centre on the spot (zoomed in enough to see the road), ringed.
    const map = window.tracker.map;
    if (map) {
      if (!S.ring) {
        S.ring = new google.maps.Marker({
          clickable: false,
          zIndex: 60,
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 22, fillOpacity: 0, strokeColor: "#ff6a00", strokeWeight: 4 },
        });
      }
      S.ring.setPosition({ lat: p.lat, lng: p.lng });
      S.ring.setMap(map);
      if ((map.getZoom() || 0) < 11) map.setZoom(12);
      map.panTo({ lat: p.lat, lng: p.lng });
    }
    window.Profile?.markTime?.(p.utcMs);
  }

  function step(d) {
    const n = S.i + d;
    if (n < 0 || n >= S.seq.length) return;
    S.i = n;
    show();
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("btn-album").addEventListener("click", () => open());
    $("album-close").addEventListener("click", close);
    $("album-prev").addEventListener("click", () => step(-1));
    $("album-next").addEventListener("click", () => step(1));
  });

  // ← → step through the album while it's open (ahead of the day-dot keys); Esc closes it.
  document.addEventListener("keydown", (e) => {
    if (!S.open || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if (e.key === "Escape") return close();
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    step(e.key === "ArrowRight" ? 1 : -1);
  }, true);

  // A different day picked while the album is open: show that day's photos.
  document.addEventListener("tracker:day-selected", () => {
    if (!S.open) return;
    const current = S.seq[S.i];
    S.seq = photoSequence();
    if (!S.seq.length) return close();
    S.i = Math.max(0, S.seq.indexOf(current));
    show();
  });

  window.Album = { open, close, isOpen: () => S.open };
})();
