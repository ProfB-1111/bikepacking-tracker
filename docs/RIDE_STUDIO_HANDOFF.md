# Ride Studio — handoff (as of 2026-12-20)

Everything a new chat needs to pick up Ride Studio work. A live copy is kept in
`ProfB-1111/bikepacking-tracker` at `docs/RIDE_STUDIO_HANDOFF.md`; prefer it if
it's newer.

---

## 1. What it is

Ride Studio is a self-hosted bikepacking tracker: a live map family and friends
follow, a photo album, and rider tools (Studio home, Workshop, offline planner,
Go somewhere, Base Camp settings). Free hosting: **GitHub Pages** (website) +
a **Cloudflare Worker** with **Workers KV** (backend). Positions come from a
Garmin inReach (MapShare) or SPOT; finished rides optionally arrive from Garmin
Connect or Ride with GPS.

It exists twice:

| | Evan's own | The kit |
|---|---|---|
| Repo | `ProfB-1111/bikepacking-tracker` | `ProfB-1111/ride-studio` (was `ride-tracker-kit`; GitHub redirects) |
| Site | https://profb-1111.github.io/bikepacking-tracker/site/ | https://profb-1111.github.io/ride-studio/site/ |
| Studio (bookmark) | …/bikepacking-tracker/site/studio.html | each rider's copy: …/site/studio.html |
| Worker | `https://bikepacking-feed.benej435.workers.dev` (Worker `bikepacking-feed`, KV `bikepacking-rides` bound as `RIDES`) | each rider's own |
| Branches | `main` (live) | `main` (work), `release` (what riders update to) |
| Version | tracks the kit (`site/version.json`) | **1.3.14, Worker 4** (released 2026-12-30) |

Known riders: Evan, and one friend who set up from the kit at 1.0.1 (will see
the 1.1.2 update card in her Base Camp).

## 2. Pages (site/)

| Page | File | Script(s) | Notes |
|---|---|---|---|
| Studio home | `studio.html` | `js/studio-home.js` | Today / Tomorrow / Day 1 / Ride at a glance cards, mini maps (MapLibre + the route's `.pmtiles`), calendar, Needs you, version footer. Gear → Base Camp. Online first, offline cache `studio-data-v1`. |
| Live map | `index.html` | `map-init.js`, `progress.js`, `photos.js`, `profile.js`, `day-view.js`, `weather.js`, `friends-map.js` | Public page for followers. Rider sees **Friends' rides**. |
| Photo album | `album.html` | `album-page.js`, `friends-map.js` | Public. Rider sees Friends' rides. "Favorites" in the day menu: photos by votes. |
| Rides | `rides.html` | `rides-page.js`, `ride-list.js` | Public. Live, coming up and finished rides as cards; replaced the ride drop-downs on the map and album. |
| Offline planner | `plan/index.html` | `plan/plan.js`, `plan/sw.js` | Also installable as its own app ("Ride planner"); optional Google map via Map Tiles API online. |
| Workshop | `routes.html` | `routes-page.js`, `css/routes.css` | Ride section (picker, + New ride, Edit this ride), files per ride (IndexedDB `route-workshop`), POIs, downloads, **Send to Public Map**, **Export / Import** between devices. |
| Ride editor / Base Camp | `admin.html` | `admin.js` | Base Camp = settings (privacy, follow QR, tools, updates in the kit) and Edit rides, the list of rides (`#rides`). Ride editor (with the daily plan; `?to=plan` goes straight to it) opens from there or from the Workshop: `admin.html?from=workshop#ride=<id>` or `#new` (blank, made on Save). |
| Go somewhere | `go.html` | `go.js` | BRouter bike routing, GPX download. |
| Setup guide | `guide/*.html` | `js/guide.js` (menu list), `js/setup.js` (fields, checks, Switch a device or service), `css/guide.css` + `css/setup.css` | Pages: index, copy, device, map, worker, connect, check, first-ride; Optional: recorded-tracks, one-tap, private-map; Information: everything, updating, change, help. `setup.html` only redirects old links (#s1–#s7, #change, #autotrack, #updates, #features, #secret-pic). |
| Share page | `get/index.html` (repo root) | inline | "What it can do" with the screenshot tour. Screenshots in `get/shots/`. |

Shared scripts: `js/app.js` (installed-app tabs: Studio, Map, Album, Plan,
Workshop, Go; follower app RideTracker: Map, Photo album, Rides; planner app: no tabs;
**no tabs when framed**), `js/feedback-button.js` (Feedback button on every
page), `js/units.js`, `js/geo.js`.

App kinds (sessionStorage `rs.app`): `rider`, `map` (followers), `plan`.
Manifests: `app.webmanifest` (`studio.html?app=rider`), `map.webmanifest`
(`./?app=map`), `plan/manifest.webmanifest` (`./?app=plan`).

Service workers: `sw-app.js` (cache `rs-app-vN`) and `plan/sw.js`
(`plan-app-vN`). **Bump N, and the `?v=<UTC yyyymmddHHMM>` tags on changed
scripts/styles, whenever they change.**

## 3. Worker (worker/worker.js)

Endpoint list is in the file's header comment. Main groups:
- Public: `/config`, `/rides`, `/rides/<id>`, `/rides/<id>/routes/<rid>`, `/rides/<id>/track`, `/rides/<id>/trail`, offline maps from the repo's `offline-maps` release (kit: `/tiles/<owner>/<repo>/<file>`; Evan's: `/tiles/<ride>--<route>.pmtiles|.json`).
- Admin (`Authorization: Bearer <ADMIN_PASSWORD>`): rides CRUD, routes, track, plan, privacy, `autotrack` (Garmin Connect / Ride with GPS, per-service on/off), `build-maps`, `update` (kit), **`/admin/workshop`** (Export/Import, KV `workshop`, `workshop:meta`, 20 MB cap) and **`/admin/friends`** (KV `friends`, ≤30 `{name,url}`).
- `WORKER_VERSION` (kit: 2) is reported in `/config` as `workerVersion`; Base Camp compares it with `site/version.json` `worker`.

Kit settings (Cloudflare variables): `RIDES` binding, `ADMIN_PASSWORD` (secret),
`MAPSHARE_ID` or `SPOT_FEED_ID`, `GOOGLE_MAPS_KEY` / `GOOGLE_DRIVE_KEY` (text,
referrer-restricted), optional `MAPSHARE_PASSWORD`, `SPOT_FEED_PASSWORD`,
`GARMIN_CONNECT_KEY`, `RWGPS_API_KEY`, `RWGPS_CLIENT_ID`, `RWGPS_CLIENT_SECRET`,
`RWGPS_API_SECRET`, `GITHUB_TOKEN` (one-tap maps/updates).

## 4. Differences: Evan's tracker vs the kit

- **Worker address:** kit reads `site/settings.js` (`TRACKER_SETTINGS.workerUrl`); Evan's reads `data/trips.json` → `feedProxy`.
- **Maps:** kit chooses free map (Leaflet/OSM) or Google via `trackerLoadMaps()` / `js/free-maps.js`; Evan's loads Google with a hard-coded, referrer-restricted key. Planner: kit reads the Google key from `/config` (`plan.gkey`), Evan's is hard-coded.
- **Kit only:** private maps (`viewkey.js`, `boot.js`), the update card (Web Update / Web and Worker Update), `.github/workflows` (`update.yml`, `undo-update.yml`, `offline-map.yml`), `settings.js`, `free-map-demo.html` (Evan's has a copy for the guide preview).
- **Evan only:** `feedback-worker/` (the relay that files Feedback as issues), `SETUP.md` (this copy's details + pre-ride checklist), and a **preview copy of the guide and share page** (`site/guide/`, `get/`) — keep it in step with the kit.
- Porting tracker → kit: `git diff <last-ported> HEAD -- site worker` from the tracker, apply to the kit with `patch -p1 -F3`, then hand-fix rejects (usually script tags, Google loader vs `trackerLoadMaps`, kit-only links). Review every fuzzed hunk.

## 5. Feedback

- Button at the bottom of every rider page (`js/feedback-button.js`): kind, text, optional screenshot (html2canvas-pro; the original html2canvas fails on `color-mix()`) → POST to `https://ride-studio-feedback.benej435.workers.dev/feedback` → issue in `ProfB-1111/ride-studio` (labels `bug` / `enhancement` / `question`). Fallback: the GitHub issue forms (`.github/ISSUE_TEMPLATE/1-bug.yml`, `2-idea.yml`, `3-setup-help.yml`).
- **Worker updates by button:** Actions → Update Worker (`update-worker.yml`, `scripts/update-worker.mjs`) puts `worker/worker.js` from `main` into `bikepacking-feed`, code only. Don't use `wrangler deploy`: it drops settings made in the dashboard. Repository secrets: `CLOUDFLARE_API_TOKEN` (this Worker only, Editor; expires), `CLOUDFLARE_ACCOUNT_ID`.
- Relay: Cloudflare Worker `ride-studio-feedback`, code `feedback-worker/feedback.js` in Evan's repo; KV binding `FEEDBACK`; secret `GITHUB_TOKEN` (fine-grained, ride-studio only, Issues read/write). **Token expires 2027-12-20**; a scheduled task reminds Evan on 2027-12-06. Limits: 5/hour per connection, 60/day, 5000 chars, one picture.
- Contact info: optional box on the form → KV `contact:issue-<number>` (180 days), read by Evan in Cloudflare; never in the issue, no Worker address returns it. With an older relay the form still sends and says the contact info couldn't be saved.
- Evan gets issue emails via repo Watch → Issues and "Include your own updates" (the relay posts as him).
- To work through feedback: `gh issue list -R ProfB-1111/ride-studio`, batch fixes into the tracker, log for the kit, release on Evan's go-ahead.

## 6. Releasing the kit (summary of MAINTAINING.md)

1. Changes tested in Evan's tracker and listed in `docs/KIT_PENDING.md`.
2. Port to the kit, set `site/version.json` (`version`, `date`, `notes`, and `worker` + `workerNotes` if the Worker changed), `WORKER_VERSION`, cache names and `?v=` tags.
3. Test (below), commit locally, show Evan; **push only on his go-ahead**:
   `git push origin main && git push origin main:release`
4. Clear `docs/KIT_PENDING.md`.

Git identity used: `git -c user.name=ProfB-1111 -c user.email=ProfB-1111@users.noreply.github.com commit …`, push with `git -c push.negotiate=true push`.

## 7. Testing

The test harness is in this repo, in `test/` (see `test/README.md`). It tests
this tracker by default and the kit with `RS_REPO=<kit checkout>`:

    cd test && npm install && npm test                      # the tracker
    RS_REPO=../../ride-studio npm test                      # the kit (path to its checkout)

- Mock Worker (`test/mock/server.mjs`, 127.0.0.1:8787): runs the repo's `worker/worker.js` unchanged with an in-memory KV, `caches.default`, and fake MapShare/SPOT feeds; Garmin Connect, Ride with GPS, GitHub and iCloud answer "nothing here".
- Playwright (Node, `@playwright/test`): `https://testrider.github.io/<repo>/…` served from disk, the Worker address (and the tracker's hard-coded one) sent to the mock; CDN libraries from `node_modules`; Open-Meteo, Photon, BRouter and map tiles faked; the tracker's Google Maps replaced by a Leaflet stand-in (the kit's `free-maps.js`). Any other outside request fails the test.
- Checks: no page errors, no 404s, no sideways scroll, phone (390 px) and desktop widths, follower vs rider, installed app, live-map states, Base Camp, Workshop Export, Go somewhere, both service workers with no signal.
- Not covered: real iPhone Safari (WebKit), real Google Maps, Garmin Connect / Ride with GPS beyond "not set up".

## 8. Current state and open items

- Kit **1.1.2 / Worker 2** released 2026-12-20. Pending list empty.
- Evan: paste the latest `worker/worker.js` into Cloudflare (needed for Export/Import and Friends' rides) if not done; swap map links with his friend in Friends' rides.
- Not yet confirmed: Ride with GPS **Connect** step on Evan's tracker (Workshop → Edit this ride → Recorded tracks → Connect Ride with GPS).
- Studio mini maps on Evan's computer: now fall back to downloading the whole map file; if still a drawing, hover the card for the reason.
- A real test outing (tracking, map, Studio, a recorded ride arriving, planner offline) before the next trip.
- Ideas parked: one-tap friend shortcut beside Friends' rides; both riders on one map; translations (wait for requests).

## 9. Decisions worth remembering

- Base Camp is settings only; all ride work is in the Workshop. "Send to Public Map", "Export / Import", "POIs" (not notes), "Web Update / Worker Update", "Switch a device or service", "Your own copy of Ride Studio".
- Each rider's Follow QR is built from their own site address; that link is also what friends paste into Friends' rides.
- Friends' rides show the friend's own pages in a frame (their photos and map style work); violet tint `#2a2548` while viewing a friend.
- Name "Ride Studio" kept on purpose (searched: no software conflict; a Ride Studio Cafe bike shop exists in Lexington, MA).
