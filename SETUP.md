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
6. Worker → **Settings → Variables and Secrets → Add**: type **Secret**,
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
2. **Add route file**: GPX or KML from My Maps, Ride with GPS, Komoot,
   Garmin, etc. The first route becomes the **main** route (blue); later
   ones are **alternates** (light blue). Switch roles, rename, hide or
   remove any route at any time; route changes save immediately.
3. **Start date**: pick it from the calendar. GPS pings count from local
   midnight that day, in the timezone of the main route's start.
4. **Google Drive photo folder**: paste the folder's share link. The page
   checks it can see the photos; the folder must be shared "Anyone with
   the link: Viewer".
5. **Save**.

The ride goes **live** automatically on the start date: the public map
shows it by default, pulls the whole ride from Garmin on each visit, and
refreshes every 5 minutes.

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

## 4. After the ride

Admin page → ride → **Archive ride**. Garmin's pings are copied into
storage and the ride moves to past rides. **Add GPS points from a file**
merges a device GPX (or a MapShare KML export) into an archived ride, for
stretches Garmin missed. **Reopen as live** undoes an archive.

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
