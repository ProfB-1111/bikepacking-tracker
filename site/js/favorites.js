/**
 * favorites.js — "Crowd favorites" on the live map: a row of the photos with
 * the most hearts, or the newest ones to vote on. On a finished ride the
 * "Photo of the trip" takes its place: the rider's pick, else the most votes.
 */
(function () {
  const ROW_MAX = 12, ROW_MIN = 3; // topped up with new photos to vote on
  const box = document.getElementById("favorites");
  let sig = "";

  function albumHref(extra) {
    return `album.html?${new URLSearchParams({ ride: window.tracker.ride.id, ...extra })}`;
  }

  function picture(p, px) {
    const img = document.createElement("img");
    img.loading = "lazy";
    img.alt = p.name || "";
    retryWhenExpired(img, p, (q) => mediaUrl(q, px));
    img.src = mediaUrl(p, px);
    return img;
  }

  function head(title, right) {
    const h = document.createElement("div");
    h.className = "sc-head";
    const t = document.createElement("h2");
    t.textContent = title;
    h.append(t, right);
    return h;
  }
  function link(text, href) {
    const a = document.createElement("a");
    a.textContent = text;
    a.href = href;
    return a;
  }

  function row(photos, best) {
    const fresh = photos.slice().sort((a, b) => b.utcMs - a.utcMs).filter((p) => !best.includes(p));
    const list = best.length ? best.slice(0, ROW_MAX).concat(fresh.slice(0, Math.max(0, ROW_MIN - best.length))) : fresh.slice(0, ROW_MAX);
    const out = [head("Crowd favorites", best.length ? link(`See all ${best.length}`, albumHref({ show: "favorites" })) : link("Photo album", albumHref({})))];
    if (!best.length) {
      const p = document.createElement("p");
      p.className = "sc-note";
      p.textContent = "No votes yet. Here are the newest photos: tap a heart on any you like.";
      out.push(p);
    }
    const line = document.createElement("div");
    line.className = "fav-row";
    list.forEach((p) => {
      const cell = document.createElement("div");
      cell.className = `fav${p.video ? " video" : ""}`;
      const open = document.createElement("button");
      open.type = "button";
      open.className = "fav-open";
      open.setAttribute("aria-label", `${p.video ? "Video" : "Photo"}, ${dayLabel(p.dayKey)}: show it on the map`);
      open.append(picture(p, 400));
      open.addEventListener("click", () => {
        window.tracker.map.panTo({ lat: p.lat, lng: p.lng });
        showPhoto(p);
        document.querySelector(".map-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
      });
      cell.append(open, RideSocial.heart(p));
      line.append(cell);
    });
    out.push(line);
    return out;
  }

  function trip(p, picked) {
    const says = document.createElement("span");
    says.className = "sc-soft";
    says.textContent = picked ? `${RideSocial.data().rider || "The rider"}'s pick` : `${RideSocial.plural(RideSocial.votesFor(p))}, in the lead`;
    const big = link("", albumHref({ photo: p.id }));
    big.className = `trip-photo${p.video ? " video" : ""}`;
    big.append(picture(p, 1000));
    const vote = link("", albumHref({ show: "favorites" }));
    vote.className = "sc-go";
    vote.innerHTML = `${RideSocial.HEART}<span>Vote for your favorites</span>`;
    return [head("Photo of the trip", says), big, vote];
  }

  function render(tap) {
    const { ride, photos } = window.tracker;
    box.hidden = !(RideSocial.on && ride && photos?.length);
    if (box.hidden) { sig = ""; return; }
    const best = RideSocial.ranked(photos);
    const pick = ride.status === "archived" && (photos.find((p) => p.id === ride.highlight) || best[0]);
    // The same photos in the same order: only the hearts change. Nor does the
    // row move under a finger: a tap's new order comes with the next news.
    const now = JSON.stringify([ride.id, ride.status, ride.highlight, pick && [pick.id, RideSocial.votesFor(pick)], best.map((p) => p.id), photos.length, photos.reduce((t, p) => Math.max(t, p.utcMs), 0)]);
    if (now === sig || (tap && sig && !pick)) return;
    sig = now;
    const at = box.querySelector(".fav-row")?.scrollLeft || 0;
    box.replaceChildren(...(pick ? trip(pick, pick.id === ride.highlight) : row(photos, best)));
    const line = box.querySelector(".fav-row");
    if (line) line.scrollLeft = at;
  }

  document.addEventListener("social:changed", (e) => render(e.detail.tap));
  document.addEventListener("tracker:photos", () => render());
})();
