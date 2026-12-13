# Setup

## 1. Deploy the feed proxy (once, ~5 min)

1. Sign up / log in at <https://dash.cloudflare.com> (free plan is enough).
2. **Workers & Pages → Create → Create Worker.** Name it
   `bikepacking-feed` → **Deploy** (deploys a placeholder).
3. **Edit code**, delete the placeholder, paste all of `worker/worker.js`,
   **Deploy**.
4. Copy the Worker's URL (`https://bikepacking-feed.<account>.workers.dev`)
   into `"feedProxy"` in `data/trips.json`.
5. Test in a browser — both should return JSON:
   - `<worker-url>/track?d1=2026-07-04T00:00Z&d2=2026-07-22T00:00Z`
     (expect ~664 features)
   - `<worker-url>/route?mid=1hEtjfG36Mllh9n_YwuIv_vZprvA6zLQ`

Free-plan limit is 100,000 requests/day; with the 5-minute cache, family
traffic uses a tiny fraction.

## 2. Before each ride

**Garmin (most failures happen here, not on the website):**
- [ ] Device is on the Garmin Explore account that owns MapShare `EBsMap`,
      with an active subscription.
- [ ] MapShare is **on** and has **no password** (Explore → Social).
- [ ] Tracking interval set (10 min recommended; 0 sends nothing).
- [ ] Satellite tracking is turned **on** in the device menu when riding —
      being powered on is not enough.
- [ ] After setup, send one tracking point and confirm it appears at
      `https://share.garmin.com/EBsMap`.

**Website:**
- [ ] Draw the route in a **public** Google My Maps map; note its `mid`
      (from the share link).
- [ ] Add the trip to `data/trips.json` (see README) with
      `"track": { "live": true }`, `"route": { "myMapsId": "…" }`, the start
      date, and the timezone(s) you'll ride in. Set `defaultTrip` to it.
- [ ] Commit, wait ~1 min for Pages, open the site and check the status
      line says "Live".

## 3. After the ride — archive it

1. Save Garmin's export for the trip dates (open in a browser, save file):
   `https://share.garmin.com/Feed/Share/EBsMap?d1=<start>z&d2=<end>z`
   e.g. `d1=2027-03-01T00:00z&d2=2027-03-20T00:00z`
2. Save the route: `<worker-url>/route?mid=<mid>` → `route.geojson`
3. Run: `node scripts/archive_trip.mjs <trip-id> <export.kml> route.geojson`
4. In `data/trips.json`, switch that trip's `route`/`track` to
   `{ "file": "trips/<trip-id>/…" }` and add an `end` date.
5. Commit.

## API keys

The Google Maps key (`site/index.html`) and Drive key (`site/js/photos.js`)
are browser keys and are necessarily public. Keep both restricted in
Google Cloud Console to `profb-1111.github.io/*` and to their single API.

## Local testing

Serve the **repo root** (not `site/`), e.g. `python -m http.server`, then
open `http://localhost:8000/site/`. The Maps key only works on the Pages
domain, so a local Maps view needs a temporary key with `localhost`
allowed.
