# Ride Studio tests

A mock Cloudflare Worker plus Playwright tests for the site. Not part of the
site: nothing here is loaded by any page.

## Run

```sh
cd test
npm install                # once: Playwright + the map libraries the pages load from CDNs
npx playwright install chromium   # once, if this machine has no Playwright browser yet
npm test                   # all tests, phone (390 px) and desktop widths
npx playwright test specs/live-map.spec.mjs --project=phone   # some of them
```

This tests the repo it sits in (Evan's tracker). To test the kit, point it
at a checkout of `ride-studio`: `RS_REPO=/path/to/ride-studio npm test`.
Kit-only checks (private maps, `setup.html`) are skipped on the tracker.

Before a kit release, `test/upgrade.sh /path/to/ride-studio [from]` makes a
rider's copy of the last release and updates it to that checkout with the
release's own scripts, by one tap in Base Camp (`specs/kit-upgrade.spec.mjs`).

## How it works

- **Mock Worker** (`mock/server.mjs`, port 8787, started by Playwright): runs
  `worker/worker.js` unchanged in Node, with an in-memory KV (`RIDES`),
  an in-memory `caches.default`, and fake outside services (`mock/upstreams.mjs`):
  a MapShare KML feed and SPOT feed built from test positions; Garmin Connect,
  Ride with GPS, GitHub and iCloud answer "nothing here". Any other outside
  call is refused and listed at `GET /__mock/calls`. `POST /__mock/later {seconds}`
  puts the Worker's clock forward.
  Its admin password is `test-admin-pw` (fake, only for the mock).
  Run it alone with `npm run mock` and point a browser's `settings.js` at it
  to click around.
- **Browser** (`lib/site.mjs`): `https://testrider.github.io/<repo>/…`
  is served from the files on disk. The Worker address the pages use
  (kit: a `settings.js` written by the test; tracker: `data/trips.json` with
  `feedProxy`, plus the address written into `studio-home.js` and `plan.js`)
  goes to the mock, never to a real Worker.
- **Google Maps** (tracker pages load it with their own key): replaced by
  Leaflet plus the kit's `free-maps.js` (copy in `lib/vendor/`), which gives
  the same small part of `google.maps`. Places search always finds "Testville".
  jsDelivr / cdnjs files come from `node_modules`; map tiles, fonts,
  Open-Meteo, Photon and BRouter are faked (`lib/fakes.mjs`). Any other
  outside request fails the test.
- Each test starts with an empty Worker; `lib/seed.mjs` makes a ride (live,
  upcoming or finished) with two routes and pings through the Worker's own
  admin API.
- Options per test: `test.use({ who: "rider" })` (signed in to Base Camp) or
  `"follower"`; `test.use({ standalone: true })` for the installed app.
  `test.use({ hour: 15 })` sets the clock to that hour in New York, for tests of
  a ride in the last hours (just after midnight it would span two days).
  `network(false)` / `network(true)` turns the signal off and on;
  `network("weak")` leaves every request unanswered while the phone says "online".

## What's covered

| File | Checks |
|---|---|
| `specs/smoke.spec.mjs` | Every page and guide page opens for follower and rider: no script errors, no 404s, no unstubbed outside calls, no sideways scroll |
| `specs/live-map.spec.mjs` | Live map states (riding, no recent update, done for today, waiting, upcoming, finished, no rides), track and route drawn, profile, weather, private tracker lock, album, follower app tabs |
| `specs/live-map-riding.spec.mjs` | While riding the live map opens on the rider (today and the route ahead) and follows until touched; at camp or overnight it shows the last day's ride; photos settle when the recorded activity arrives or from their file names; Screenshot this page on the live map, and that it skips photos off the screen |
| `specs/live-map-glance.spec.mjs` | Ride at a glance on the live map: squares in the map's day colours, tapping a day and its photos, rest days, no plan, no route, finished, upcoming, nothing of the rider's own for followers |
| `specs/photo-groups.spec.mjs` | Live map: photos close together share a numbered pin that splits and joins with the zoom, its pop-up's count and thumbnails, a picked day, Hide photos |
| `specs/rider-pages.spec.mjs` | Studio home cards, Base Camp sign-in and daily plan, Workshop GPX + Export, Friends' rides, Go somewhere search → route → GPX |
| `specs/studio-day-over.spec.mjs` | Studio home once the day's riding is over (tracking off, or the recorded ride arrived): Today ends and Tomorrow starts where the rider stopped; riding on goes back to the plan |
| `specs/studio-rest-day.spec.mjs` | Today's square in Studio marks today as a rest day and undoes it (Tomorrow and the finish date follow); the live map says so to followers; riding over 2 km makes it a riding day again; Base Camp doesn't list it as a removed day |
| `specs/studio-saved-first.spec.mjs` | Studio home opens from its saved copy on a weak signal, changes only what's new, keeps routes and the little maps until they change, doesn't interrupt typing, offers a newer Ride Studio |
| `specs/studio-ride-records.spec.mjs` | Ride at a glance: highest point, longest day, most climbing, average day (without a day still being ridden); live, upcoming, finished, and no elevations |
| `specs/studio-wx-card.spec.mjs` | Studio home's weather opens the live map's weather card (Today, Tomorrow, Day 1), also from the saved forecast without signal; the hours scroll sideways and show the wind, there and on the live map; Today moves from where the rider is to where the day ends; the country's own weather service; the circle and "?" still do their own job |
| `specs/social.spec.mjs` | Messages, kudos, photo votes, thoughts on the day, crowd favorites, the Rides page, "Show in Rides", the three highlight photos, emojis, the "New" strip and writing thoughts on Ride Studio's home: the Worker's counting (30 people at once), limits and refusals; the live map, album, Rides and Base Camp; everything again with the Worker from before |
| `specs/friends-social.spec.mjs` | Friends' rides with a second site and Worker: messages, kudos and votes on a friend's page inside Studio go to the friend and are remembered; also with nothing stored. `FRIEND_REPO=<checkout>` gives the friend another copy, e.g. one without messages |
| `specs/help-icons.spec.mjs` | "?" help icons on Studio, Base Camp, Workshop, Planner, live map and Go: each shows, opens on hover (computer) or tap (phone), stays on screen, and tapping one doesn't open the card or button it sits on |
| `specs/workshop-poi-move.spec.mjs` | Workshop POI pins: on a phone a brushed pin stays put, press and hold asks "Move?", Move it then drag moves it (with Undo), a hold on the map still adds a POI; on a computer pins drag straight away |
| `specs/feedback-contact.spec.mjs` | Feedback form's contact box against the real `feedback-worker/feedback.js`: kept privately, never in the issue or readable from the Worker; still sends with an older Worker |
| `specs/guide-album.spec.mjs` | Optional guide page "A photo album for your ride": in the menu and at a glance, Drive / iCloud choice shows only its steps, Check my album link for good, unshared, refused, keyless and not-a-link cases |
| `specs/guide-album-links.spec.mjs` | Base Camp links to the photo album guide from Tools and settings and from the ? on Photo folder |
| `specs/planner-saved-first.spec.mjs` | Planner opens from its saved copy (ride, routes, map) at once on a weak signal; newer rides, routes and planner versions arrive behind it |
| `specs/planner-weather.spec.mjs` | Today's weather on the planner's map: the button and Studio's card, now follows the phone while the day's end stays put, no permission, far from the route, one place without a plan or when done, no signal, only on a ride under way |
| `specs/planner-worker-settings.spec.mjs` | Kit only: a private tracker's password and a new Google key are asked for behind the planner's saved copy; nothing is fetched before the password |
| `specs/update-worker.spec.mjs` | The Update Worker button's script (`scripts/update-worker.mjs`) against a pretend Cloudflare: only the code changes; a lost setting or schedule, or code that crashes, puts the old version back; a refused key or code changes nothing |
| `specs/base-camp-worker-update.spec.mjs` | Base Camp's Update Worker: starts, shows running / worked / didn't, Undo (two taps), no second run at once, and only the GitHub link with no token, a dead one or an older Worker |
| `specs/offline.spec.mjs` | Planner and Studio home open with no signal; other pages fall back to `offline.html`; all files the service workers keep exist; every script/style a page loads exists |

Known issues the tests found are listed in `lib/expected.mjs` (allowed so the
suite stays green; remove each once fixed).

Known gaps: WebKit (real iPhone Safari) isn't run; Google Maps mode isn't
covered (needs a key); Garmin Connect / Ride with GPS / one-tap updates are
only checked as far as "not set up".
