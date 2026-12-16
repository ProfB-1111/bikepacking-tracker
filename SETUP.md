# Setup

Public map: `https://profb-1111.github.io/bikepacking-tracker/site/`
Admin page: `https://profb-1111.github.io/bikepacking-tracker/site/admin.html`

## 1. Deploy the backend Worker (once, ~10 min)

Cloudflare's dashboard wording shifts now and then; the pieces are the same.

1. Sign up / log in at <https://dash.cloudflare.com> (free plan is enough).
2. **Storage & Databases → KV → Create namespace**, name it `bikepacking-rides`.
3. **Workers & Pages → Create → Create Worker**, name it `bikepacking-feed`,
   **Deploy** (deploys a placeholder).
4. **Edit code**: delete the placeholder, paste all of `worker/worker.js`,
   **Deploy**.
5. Worker → **Settings → Bindings → Add → KV namespace**:
   variable name `RIDES`, namespace `bikepacking-rides`. Save / deploy.
6. Worker → **Settings → Runtime variables and secrets → + Add Variable**: type **Secret**,
   name `ADMIN_PASSWORD`, value = the password you'll use on the admin page.
   Save / deploy.
7. Copy the Worker's URL (`https://bikepacking-feed.<account>.workers.dev`)
   into `"feedProxy"` in `data/trips.json` and commit.
8. Open the admin page, sign in with that URL and password, and tap
   **Import ride** to move the July 2026 ride over.

Check: `<worker-url>/rides` in a browser should return `[]` (before the
import) or a list of rides.

Free-plan limits (100,000 Worker requests/day, 100,000 KV reads/day,
1,000 KV writes/day) are far above what a family-followed ride uses.

## 2. Plan a ride (admin page, phone or computer)

1. **New ride** → name it.
2. **Add route files**: one or several GPX/KML files at once (My Maps,
   Ride with GPS, Komoot, Garmin…). Each starts as a **main route**
   (deep blue); untick **Main route** to make it an **alternate** (dashed
   blue). Untick **Shown** to hide a route from the public map. Route
   changes save immediately.
   Files without elevation (e.g. My Maps KML) get it looked up during the
   upload (Copernicus DEM via Open-Meteo); routes added earlier show an
   **Add elevation** button. Elevation drives the profile under the map.
3. **Preview on map** shows every route over Google Maps; **View** (or
   tapping a line) highlights one route in orange so you can tell which
   file is which. The preview only loads Google Maps when you tap it.
4. **Start date**: pick it from the calendar. GPS pings count from local
   midnight that day, in the timezone where the first main route starts.
5. **GPS update interval**: your device's tracking interval (usually 10
   minutes). The public map checks for a new position once per interval,
   about 2 minutes after each expected ping, and shows a countdown.
6. **Google Drive photo folder**: paste the folder's share link. The page
   checks it can see the photos; the folder must be shared "Anyone with
   the link: Viewer".
7. **Save**.

The ride goes **live** automatically on the start date and the public map
opens it by default. Each day's progress is drawn over the planned route
in its own colour (snapped to the main routes, so it follows the roads and
gives miles per day); tap a coloured line or a day to focus on it. Viewers see "Next update ~m:ss"; a tab in the
background skips its checks and catches up when it's looked at again.
After "Tracking turned off" the map checks every 30 minutes instead.

## 3. Before each ride: Garmin checklist

Most failures happen here, not on the website.
- [ ] Device is on the Garmin Explore account that owns MapShare `EBsMap`,
      with an active subscription.
- [ ] MapShare is **on** and has **no password** (Explore → Social).
- [ ] Tracking interval set (10 min recommended; 0 sends nothing).
- [ ] Satellite tracking turned **on** in the device menu when riding —
      being powered on is not enough.
- [ ] Send one tracking point and check the admin page's ride banner says
      "Live: … pings, last one … ago".
- [ ] **Turn tracking off on the device when you stop for the day.** The
      public map then says "Done riding for today · stopped 6:42 PM" and
      checks only every 30 min until tracking comes back on.

## 4. After the ride

Admin page → ride → **Archive ride**. Garmin's pings are copied into
storage and the ride moves to past rides. **Reopen as live** undoes an archive.

**Recorded tracks** (any time, live or archived): export each activity as
GPX from Garmin Connect or Strava and add it on the admin page. The map then
follows the roads actually ridden for those hours, and miles become exact.
Days without one show straight lines between pings. The day chips show
which days have a recorded track (✓) and which don't (–). Files can be
added in any order, several at once, and re-adding a day replaces it.

**Removing a day** (an accidental recording): tap the day on the admin page,
then **Remove**. Its pings, recorded track and photos are hidden everywhere;
nothing is deleted from Garmin or Drive. Tap the struck-through day to restore it.

A live ride shows at most its first 120 days; archive rides when done.

## Google Maps billing

The map uses a Google Maps key with billing on. Normal traffic stays in
Google's free monthly allowance (10,000 map loads). A $5 budget alert and
a daily quota on "Map loads per day" guard against surprises. The Drive
key (photos) needs no billing. Both keys are browser keys, so they're
public by nature; keep them restricted in Google Cloud Console to
`profb-1111.github.io/*` and to their single API.

## Local testing

Serve the **repo root** (`python -m http.server`), open
`http://localhost:8000/site/`. The Maps key only works on the Pages
domain, so a local map needs a temporary key with `localhost` allowed.

## Offline ride planner

`site/plan/` (https://profb-1111.github.io/bikepacking-tracker/site/plan/) is
an installable web app for planning at camp with no signal: pick a ride and
route, set two points (tap the route, drag the markers or the profile, or
"A = my location"), and read distance, climb, descent and high/low.

- **Install:** open it in Chrome on the phone → ⋮ → *Add to Home screen* /
  *Install app*.
- **Offline map:** the *Offline map* GitHub workflow extracts an
  OpenStreetMap basemap (Protomaps) for a corridor around each ride's
  routes: 5 km either side, 10 km around towns (GeoNames population ≥ 1,000),
  15 km around cities (≥ 50,000). It runs daily (GitHub may run it hours late) for rides that aren't
  archived and whose routes changed; run it by hand from *Actions → Offline
  map → Run workflow* (ride id, or `all`). Files go to the `offline-maps`
  release; the Worker's `/tiles/<rideId>.pmtiles` serves them.
- **Before leaving signal:** open the planner, pick the ride, tap
  *Download for offline*. Routes are stored as soon as a ride is opened.

## Route workshop

`site/routes.html` (linked from the admin page): load any GPX / KML / GeoJSON
route or track files, yours or someone else's, to see how they join on a
Google map. Ends that nearly meet show a dashed join and the gap; stretches
where two files cover the same ground are shaded red and listed under
*Overlaps* (*Select* marks that stretch). Tap a file to edit it: tap its line
for A (and B), then delete before/after A, split at A, delete A–B or keep
only A–B; reverse; undo; ✕ (or Esc) stops editing. Tap a file's colour dot
to recolour it (palette or any colour). Parts inside a file get their own colours automatically (tap a part's number to change it); colours follow their parts through splits, deletes and undo. Selecting a file shows its elevation profile under the map: parts end to end in their own colours, total climb and descent (and for A–B once set), and climb per part in the Parts list; hover or drag to see the spot on the map, tap to set A then B. Files without elevation get a *Look up elevation* button (Copernicus DEM via Open-Meteo, as on the admin page; Undo removes it). *Merge another file into this one* adds a second file after the end or before the start (turned round if it's drawn the other way), either joined into one continuous line or kept as separate parts; the other file is hidden, and Undo takes the merge back out. **Notes:** *+ Note on map*, then tap the map, drops a pin with a kind (note, alternate/bypass, water, food, lodging, camp, hazard, other), a title and a note; drag it to move, ✕ to delete (with Undo). With a file selected, notes list in order along it, show how far along and how far off route, and appear on the elevation profile. Each note belongs to one route (the file being edited when it's placed, else the nearest shown file within 2 km, else none), changeable in its *Belongs to* box. A file's download includes only its own notes as GPX waypoints with Garmin symbols; *All shown files* includes the shown files' notes plus unattached ones. Notes follow their route through merge, *Own file* and *Make each part its own file*; removing a file removes its notes (with Undo); waypoints in loaded GPX files belong to that file. Notes stay in the workshop (the tracker doesn't show them). The Name box in the Edit panel renames a file (used for downloads and for the route name sent to the tracker). Download the result as GPX (versioned
names) for the Garmin, and/or **Send to the tracker**: sends the files checked in the Files list to the chosen ride, as new main routes, new alternates, or replacing an existing route (keeps its name and role; one checked file at a time). Downloads also use the checked files, as **Track** (for the Garmin: every point; over 10,000 points a file is cut into consecutive parts that share their join points, named `Name_1of4_trk.gpx` (track inside: `Name_1of4`; unsplit: `Name_trk.gpx`); past 3 parts you're asked how many, and the line is thinned evenly, straightest stretches first, to fit) or **Route** (for MapShare: `<rte>` of at most 200 points per route, thinned the same way so bends keep their points, named `Name_rte.gpx`; one route per part of a file; the message says how far the thinned line strays). *Each checked file* gives one GPX each (or per part); *Checked files in one .gpx* puts them all in one (`Routes_trk.gpx` / `Routes_rte.gpx`). Notes go with their file (with the nearest part when split). In Chrome or Edge on a computer, Download opens a folder picker that starts in the folder last used for that format (tracks and routes remembered separately) and asks before replacing files already there; other browsers save to Downloads. Sending uses
the admin page's sign-in on the same device; routes get the same clean-up as
an admin upload (elevation is kept; if a file has none, tap *Add elevation* on
the admin page). Each ride on the admin page links to the workshop with that
ride preselected. Files stay in that browser only.

## Notes for the planner (workshop → planner)

Workshop: **+ New notes file** (a file with no line), right-click the map
(long-press on a phone) to add notes. **Notes only** download gives
`Name_wpt.gpx` (waypoints only) for the GPSMAP without touching loaded routes.
**Send notes to the planner** stores the checked files' notes on the ride
(KV `notes:<ride>`; sending a file again replaces that file's notes). They are
private: `GET/PUT /admin/rides/:id/notes` needs the admin password, the
planner fetches them only on devices signed in on the admin page and keeps a
copy for offline use. Never shown on the public map.

## Build maps now (planner button)

The planner's **Offline map → Build maps now** starts the Offline map workflow
right away (2–5 min) and loads the new maps when it's done. It asks for the
admin password once per phone. It needs a GitHub token on the Worker:

1. GitHub → profile photo → Settings → Developer settings → Personal access
   tokens → **Fine-grained tokens** → Generate new token.
2. Name: `Ride tracker map builds`. Expiration: up to a year (the admin page
   warns 30 days before it runs out, with the renewal steps). Repository access: **Only select repositories** →
   `bikepacking-tracker`.
3. Permissions → Repository permissions → **Actions: Read and write**.
   Nothing else.
4. Generate, copy the token.
5. Cloudflare → the Worker → Settings → Runtime variables and secrets →
   + Add Variable → type **Secret**, name `GITHUB_TOKEN`, paste → Deploy.

Without the token the button links to GitHub's own Run workflow page.
Worker endpoints: `POST /admin/build-maps` (start), `GET /admin/build-maps`
(latest run).

## Ride Studio (site/studio.html)

One page (bookmark it) listing every page and service (public map, album, MapShare, admin,
workshop, planner, Go somewhere, Cloudflare, Google keys, GitHub, these notes).
Linked at the bottom of the admin, workshop, planner and Go pages.

## Go somewhere (site/go.html)

Quick bike route to a place mid-ride: search Google's map (bike shop, hostel,
supermarket), tap a result, pick one of up to 3 BRouter bike routes, download
`Name_trk.gpx` or `Name_rte.gpx` and open it in Garmin Explore to sync to the
GPSMAP. Start defaults to your location; From → Search (or tap the map →
Start here) sets another start, ⇅ Swap reverses the trip.
Biking / Traffic / Satellite buttons on the map. Search needs
"Places API (New)" enabled on the Google key; tapping the map works without it.
Routes come from the public BRouter server (OpenStreetMap), so the GPX holds no
Google content. Not part of the friend's kit.

## Where the ride starts (loops)

The tracker chains the main route files start→finish. By default the start is the loose end farthest from the other files, which is ambiguous on a loop. On the admin page, tick **Use as the starting route** on the file the ride begins with, and use **⇄** to ride it the other way (the preview map shows a green dot at each route's start and a checkered flag at its finish); miles, days, the elevation profile and the start time zone count from there. Stored as `ride.start = {route, reverse}` by the Worker (needs the Worker version with this setting; removing that route sets it back to automatic).

## Password-protected MapShare (optional)

To keep MapShare private, set its password at explore.garmin.com (Social → MapShare) and add the same password to the Worker: Settings → Runtime variables and secrets → + Add Variable, type **Secret**, name `MAPSHARE_PASSWORD`, then Deploy. Garmin accepts it as Basic auth with a blank user name (tested). Check with `/mapshare-check` on the Worker.
