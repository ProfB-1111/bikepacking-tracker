# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.4.15 (Worker 5), release = a26c8f7 (kit PR 53), released 2026-12-30 on Evan's go-ahead (shorter setup, share page, How to, Change log, Edit rides, Studio from its saved copy, weather card, messages, key end dates). Before that 1.3.14, 6746715 (kit PR 52) (one Update button, green Up to date). Before that 1.3.13, 85432a4 (kit PR 49) (Base Camp under the gear, automatic token check in the guide). Before that 1.3.12, d81f1e4 (kit PR 48) on Evan's go-ahead (messages, kudos, photo votes, thoughts on the day, Past rides, Show in Rides; Update Worker button; setup guide in paste-first order). Kit-only: the rider's own name (Base Camp → Messages, KV `rider`, `/admin/rider`). `guide/how-to.html` is different in each: never copy it over. Before a release run `test/upgrade.sh` (one-tap update from the last release). Tracker-only: the "New" strip (`js/news.js`).
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

Everything up to tracker PR 117 went out in 1.4.15. Since then:

- Live map: the card under the map is called "Ride stats", for rides under way, upcoming and finished (issue 55). Studio's card keeps "Ride at a glance". Files: `site/js/ride-glance.js`, its `?v=` tag in `site/index.html` and `site/studio.html`, `site/sw-app.js` cache name. The share page's picture of it (`get/shots/see-days.jpg`) shows the old name: retake it with the next kit update.
- Live map opens faster (issue 56). Routes and recorded days are kept on the phone (`loadKept`: `force-cache`, but not in a version's first ten minutes), the ride is asked for while Google's map loads and, on a return visit, together with the list (`askAhead`, localStorage `map.last`), and the photo list is asked for before the lines are drawn. `geo.js`: days and smoothing worked out quicker, same answers. Position, ride and list are always asked fresh. No Worker change. Files: `site/js/map-init.js`, `photos.js`, `geo.js`, their `?v=` tags on every page that loads them, `site/sw-app.js` cache name; test `live-map-quick.spec.mjs`. The kit's `map-init.js` differs (viewkey, `TRACKER_BOOT`, settings.js instead of data/trips.json): port by hand.
- Weather card: each hour shows a small arrow the way the wind blows, and its speed, in Studio and on the live map (`js/weather-card.js`, `css/weather-card.css`, their `?v=` tags in `index.html` and `studio.html`, `sw-app.js` cache name). No Worker change.
- Feedback button on a friend's map, album and rides list when opened from Friends' rides; still not on the public pages (`js/feedback-button.js`, its `?v=` tag on every page, `sw-app.js` cache name). The button belongs to the page being looked at, so a friend's ride shows it once that friend's copy is updated. No Worker change. Test in `friends-social.spec.mjs`.
