/**
 * news.js — a "New" strip under the links of the live map and the album, for
 * followers who know the pages from before. It takes a line of its own, so it
 * covers nothing. Shows until the date in data-until, or until it's closed (this
 * browser remembers); not at all while the Worker doesn't have messages yet.
 */
(function () {
  const box = document.getElementById("news");
  const KEY = "rs.news.messages";
  const closed = () => { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } };
  const album = /album\.html$/.test(location.pathname);
  let off = closed();
  if (!box || off) return;

  function draw() {
    const { ride, photos } = window.tracker;
    box.hidden = off || !RideSocial.on || !ride || Date.now() > Date.parse(box.dataset.until);
    if (box.hidden || box.firstChild) return photosIn(photos);
    box.innerHTML = `<p><b>New:</b> <a>post a message</a><span data-vote> and ${album ? "vote for your favorite photos with the ♥" : "<button type=\"button\">vote for your favorite photos</button>"}</span></p><button type="button" class="news-close" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`;
    const say = box.querySelector("a");
    say.href = `${album ? `./?ride=${encodeURIComponent(ride.id)}` : ""}#messages`;
    if (!album) say.addEventListener("click", (e) => { e.preventDefault(); document.dispatchEvent(new Event("messages:open")); });
    box.querySelector("p button")?.addEventListener("click", () => document.getElementById("favorites").scrollIntoView({ behavior: "smooth", block: "center" }));
    box.querySelector(".news-close").addEventListener("click", () => {
      off = true;
      box.hidden = true;
      try { localStorage.setItem(KEY, "1"); } catch (e) { /* private window: closed for now */ }
    });
    photosIn(photos);
  }
  // No photos yet: only the messages.
  function photosIn(photos) { const v = box.querySelector("[data-vote]"); if (v) v.hidden = !photos?.length; }
  document.addEventListener("social:changed", draw);
  document.addEventListener("tracker:photos", draw);
})();
