/**
 * admin-social.js — Base Camp's side of messages, thoughts on the day, "Show in
 * Rides" and the highlight photos. admin.js calls it:
 *
 *   AdminSocial.home(ctx, rides)   the front page: the ride being ridden (or last ridden)
 *   AdminSocial.editor(ctx, ride)  the ride editor
 *
 * ctx = { api(method, path, body), toast, busy, armThen, saved(ride) }.
 * A Worker without these parts answers 404 to /social: nothing shows then.
 */
window.AdminSocial = (function () {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const button = (cls, text, fn) => {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", () => fn(b));
    return b;
  };
  const path = (ride) => `/admin/rides/${encodeURIComponent(ride.id)}`;
  const social = (ctx, ride) => ctx.api("GET", `/rides/${encodeURIComponent(ride.id)}/social`).catch(() => null);
  const MD = { weekday: "short", month: "short", day: "numeric" };
  const keyOf = (t) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
  const nice = (key) => new Intl.DateTimeFormat("en-US", { ...MD, timeZone: "UTC" }).format(Date.parse(`${key}T12:00:00Z`));
  function ago(t) {
    const min = Math.round((Date.now() - t) / 60000);
    if (min < 1) return "just now";
    if (min < 60) return `${min} min ago`;
    if (min < 24 * 60) return `${Math.round(min / 60)} h ago`;
    return new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  const draft = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private window */ } },
  };

  // The ride's days so far, newest first (the phone's own date for today).
  function daysOf(ride) {
    const status = RideList.status(ride), first = ride.startDate || (ride.startUtc ? keyOf(Date.parse(ride.startUtc)) : "");
    if (status === "planned" || !first) return [];
    const last = status === "archived" && ride.endUtc ? keyOf(Date.parse(ride.endUtc)) : keyOf(Date.now()), out = [];
    for (let t = Date.parse(`${last}T12:00:00Z`), stop = Date.parse(`${first}T12:00:00Z`); t >= stop && out.length < 400; t -= 86400000) out.push(new Date(t).toISOString().slice(0, 10));
    return out.map((key, i) => ({ key, name: status === "live" ? `Day ${out.length - i} · ${nice(key)}` : nice(key) }));
  }

  // ---------- thoughts on the day ----------
  function thoughts(ctx, ride, data) {
    const days = daysOf(ride);
    if (!days.length) return null;
    const card = el("section", "so-card"), pick = el("select"), text = el("textarea"), post = button("so-go", "Post", save);
    const written = () => new Map(data.messages.filter((m) => m.day).map((m) => [m.day, m.text]));
    const draftKey = () => `rs.thoughts.${ride.id}.${pick.value}`;
    pick.setAttribute("aria-label", "Day");
    text.setAttribute("aria-label", "Your thoughts on the day");
    text.maxLength = 1000;
    RideSocial.growing(text);
    text.rows = 3;
    text.placeholder = "How was the day?";
    const options = () => {
      const have = written(), now = pick.value;
      pick.replaceChildren(...days.map((d) => { const o = el("option", "", d.name + (have.has(d.key) ? " · posted" : "")); o.value = d.key; return o; }));
      pick.value = now || days[0].key;
    };
    function label() {
      const old = written().get(pick.value), now = text.value.trim();
      post.textContent = !old ? "Post" : now ? "Save the change" : "Remove";
      post.disabled = now === (old || "");
    }
    function fill() {
      text.value = draft.get(draftKey()) ?? written().get(pick.value) ?? "";
      label();
      requestAnimationFrame(() => RideSocial.fit(text));
    }
    async function save(b) {
      const day = pick.value, words = text.value.trim(), had = written().has(day);
      await ctx.busy(b, async () => {
        await ctx.api("PUT", `${path(ride)}/thoughts`, { day, text: words });
        draft.set(draftKey(), null);
        const old = data.messages.find((m) => m.day === day);
        data.messages = data.messages.filter((m) => m !== old);
        if (words) data.messages.push({ id: old?.id || "", t: old?.t || Date.now(), name: data.rider, rider: true, day, text: words });
        ctx.toast(!words ? "Removed" : had ? "Changed" : "Posted");
        card.dispatchEvent(new Event("so:changed", { bubbles: true }));
      });
      options();
      label();
    }
    pick.addEventListener("change", fill);
    text.addEventListener("input", () => { draft.set(draftKey(), text.value === (written().get(pick.value) || "") ? null : text.value); label(); });
    options();
    fill();
    card.addEventListener("so:refresh", () => { options(); fill(); });
    card.append(el("h3", "", "Your thoughts on the day"), pick, text, post);
    return card;
  }

  // ---------- messages ----------
  function feed(ctx, ride, data) {
    const card = el("section", "so-card"), head = el("div", "so-head"), count = el("span", "so-soft"), list = el("div", "so-list");
    head.append(el("h3", "", "Messages"), count);
    const form = el("form", "so-reply"), input = el("textarea"), send = el("button", "small", "Send");
    input.maxLength = 1000;
    input.placeholder = "Write to everyone";
    input.setAttribute("aria-label", "Your message");
    form.append(input, send);
    RideSocial.growing(input, true);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return input.focus();
      ctx.busy(send, async () => {
        const out = await ctx.api("POST", `${path(ride)}/messages`, { text });
        data.messages.unshift(out.message);
        input.value = "";
        RideSocial.fit(input);
        draw();
      });
    });
    function draw() {
      const kudos = data.kudos[keyOf(Date.now())] || 0, all = Object.values(data.kudos).reduce((a, n) => a + n, 0), n = data.messages.length;
      count.textContent = `${n} message${n === 1 ? "" : "s"} · ${RideList.status(ride) === "live" ? `${kudos} kudos today` : `${all} kudos`}`;
      list.replaceChildren(...data.messages.slice().sort((a, b) => b.t - a.t).map((m) => {
        const row = el("div", `so-msg${m.rider ? " rider" : ""}`), body = el("div"), top = el("div");
        top.append(el("b", "", m.day ? `${m.name} · thoughts, ${nice(m.day)}` : m.name), el("time", "", ago(m.t)));
        body.append(top, el("p", "", m.text));
        const del = button("small danger", "Delete", (b) => ctx.armThen(b, "Sure?", () => ctx.busy(b, async () => {
          if (m.day) await ctx.api("PUT", `${path(ride)}/thoughts`, { day: m.day, text: "" });
          else await ctx.api("DELETE", `${path(ride)}/messages/${encodeURIComponent(m.id)}`);
          data.messages = data.messages.filter((x) => x !== m);
          ctx.toast("Deleted");
          draw();
          card.parentElement?.querySelectorAll(".so-card").forEach((c) => c.dispatchEvent(new Event("so:refresh")));
        })));
        del.setAttribute("aria-label", `Delete the message from ${m.name}`);
        row.append(body, del);
        return row;
      }));
      if (!data.messages.length) list.append(el("p", "hint", "No messages yet."));
    }
    card.redraw = draw;
    draw();
    card.append(head, form, list);
    return card;
  }

  async function both(ctx, ride, box, still) {
    const data = await social(ctx, ride);
    if (!still()) return null;
    box.replaceChildren();
    if (!data?.messages) return null;
    const top = thoughts(ctx, ride, data), msgs = feed(ctx, ride, data);
    if (top) {
      top.addEventListener("so:changed", msgs.redraw);
      box.append(top);
    }
    box.append(msgs);
    return data;
  }

  // ---------- Base Camp's front page ----------
  let homeRun = 0;
  async function home(ctx, rides) {
    const box = $("social-home"), run = ++homeRun, ride = RideList.pick(rides, null);
    box.replaceChildren();
    if (ride) await both(ctx, ride, box, () => run === homeRun);
    if (box.firstChild) box.prepend(el("h2", "so-ride", ride.name));
  }

  // ---------- the ride editor ----------
  let shown = "", editRun = 0;
  function editor(ctx, ride, again) {
    const key = JSON.stringify([ride.id, ride.photosFolderId, ride.status, ride.endUtc, ride.startDate]);
    if (key === shown && !again) return;
    shown = key;
    const run = ++editRun, look = $("social-look"), box = $("social-ride");
    look.replaceChildren();
    box.replaceChildren();
    both(ctx, ride, box, () => run === editRun).then((data) => {
      if (!data || run !== editRun) return;
      box.prepend(el("h2", "", "Messages and thoughts"));
      look.append(el("h2", "", "Rides page"), inRides(ctx, ride));
      const pick = highlight(ctx, ride, data);
      if (pick) look.append(pick);
    });
  }

  function inRides(ctx, ride) {
    const card = el("section", "so-card"), row = el("label", "switch so-switch"), box = el("input");
    box.type = "checkbox";
    box.checked = !ride.hidden;
    row.append(box, el("b", "", "Show in Rides"));
    box.addEventListener("change", async () => {
      box.disabled = true;
      try {
        const saved = await ctx.api("PUT", path(ride), { hidden: !box.checked });
        ride.hidden = !!saved.hidden;
        ctx.saved(saved);
        ctx.toast(saved.hidden ? "Hidden from Rides" : "Shown in Rides");
      } catch (e) { box.checked = !ride.hidden; ctx.toast(e.message, true); }
      box.disabled = false;
    });
    card.append(row, el("p", "hint", "Off hides the ride from followers without deleting it. A direct link still opens it."));
    return card;
  }

  // Up to three photos: the most votes, or the rider's own in the order tapped.
  function highlight(ctx, ride, data) {
    if (!ride.photosFolderId) return null;
    const card = el("section", "so-card so-high"), top = el("div", "trio"), grid = el("div", "so-grid"), hint = el("p", "hint", "Loading your photos…");
    let photos = [], mine = !!ride.highlight?.length, chosen = (ride.highlight || []).slice();
    const n = (p) => data.votes[RideSocial.photoKey(p)] || 0;
    const radio = (name, words, on) => {
      const l = el("label", "so-opt"), r = el("input"), t = el("span");
      r.type = "radio";
      r.name = "so-high";
      r.checked = on;
      t.append(el("b", "", name), el("small", "", words));
      l.append(r, t);
      return l;
    };
    const auto = radio("Most votes", "Changes by itself as people vote.", !mine), own = radio("My picks", "Up to three. They stay until you change them; votes still count.", mine);
    const save = button("so-go", "Save", (b) => ctx.busy(b, async () => {
      const saved = await ctx.api("PUT", path(ride), { highlight: mine ? chosen : null });
      ride.highlight = saved.highlight || null;
      chosen = (saved.highlight || chosen).slice();
      ctx.saved(saved);
      ctx.toast("Saved");
    }).then(draw));
    [auto, own].forEach((l) => l.addEventListener("change", () => { mine = own.firstChild.checked; draw(); }));
    function draw() {
      chosen = photos.length ? chosen.filter((id) => photos.some((p) => p.id === id)) : chosen; // taken out of the folder since
      const lead = photos.filter((p) => n(p) > 0).slice(0, RideSocial.TOP), show = mine ? chosen.map((id) => photos.find((p) => p.id === id)).filter(Boolean) : lead;
      auto.querySelector("small").textContent = `Changes by itself as people vote. ${lead.length ? `In the lead: ${lead.map(n).join(", ").replace(/, (\d+)$/, " and $1")} vote${lead.length === 1 && n(lead[0]) === 1 ? "" : "s"}.` : "No votes yet."}`;
      const ids = show.map((p) => p.id).join(" ");
      top.hidden = !show.length;
      if (top.dataset.ids !== ids) {
        top.dataset.ids = ids;
        top.className = `trio n${show.length}`;
        top.replaceChildren(...show.map((p, i) => { const box = el("div"), img = el("img"); img.alt = ""; img.src = mediaUrl(p, i ? 500 : 1000); box.append(img); return box; }));
      }
      grid.hidden = !mine;
      hint.hidden = !mine && photos.length > 0;
      if (photos.length) hint.textContent = !chosen.length ? "Tap up to three photos. The first one shows largest." : chosen.length < RideSocial.TOP ? "The first one shows largest. Tap a photo again to take it off." : "That's three. Tap one to take it off.";
      grid.querySelectorAll("button").forEach((b) => {
        const at = chosen.indexOf(b.dataset.id);
        b.setAttribute("aria-pressed", String(at >= 0));
        b.dataset.n = at + 1;
      });
      save.disabled = JSON.stringify(mine ? chosen : []) === JSON.stringify(ride.highlight || []) || (mine && !chosen.length);
    }
    card.append(el("h3", "", "Highlight photos"), top, auto, own, hint, grid, save);
    draw();
    (async () => {
      window.tracker.ride = ride; // an iCloud album is read by ride
      const files = dedupeFiles(isICloud(ride.photosFolderId) ? await fetchICloudFiles() : await fetchDriveFiles(ride.photosFolderId));
      const when = (f) => String(f.imageMediaMetadata?.time || f.modifiedTime || "").replace(/:/g, "-");
      photos = files.sort((a, b) => n(b) - n(a) || (n(a) ? String(a.id).localeCompare(String(b.id)) : when(b).localeCompare(when(a)))).map(photoFields);
      if (!photos.length) hint.textContent = "No photos in the folder yet.";
      grid.append(...photos.map((p, i) => {
        const b = button("so-pic", null, () => {
          if (chosen.includes(p.id)) chosen = chosen.filter((id) => id !== p.id);
          else if (chosen.length < RideSocial.TOP) chosen.push(p.id);
          draw();
        }), img = el("img");
        b.dataset.id = p.id;
        b.setAttribute("aria-label", `${p.name || `Photo ${i + 1}`}${n(p) ? `, ${RideSocial.plural(n(p))}` : ""}`);
        img.loading = "lazy";
        img.alt = "";
        img.src = mediaUrl(p, 400);
        b.append(img);
        if (n(p)) b.append(el("span", "", `♥ ${n(p)}`));
        return b;
      }));
      draw();
    })().catch((e) => { console.error(e); hint.hidden = false; hint.textContent = "Can't read the photo folder just now."; });
    return card;
  }

  return { home, editor };
})();
