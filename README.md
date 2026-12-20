# Bikepacking Tracker

A self-hosted alternative to Garmin MapShare for long-distance
bikepacking: planned routes, live GPS position, the ridden track, photos
on the map, and past rides to browse. Free hosting on GitHub Pages plus a
small Cloudflare Worker. Phone-friendly, including Base Camp.

- **Public map:** `https://profb-1111.github.io/bikepacking-tracker/site/`
- **Admin page:** `https://profb-1111.github.io/bikepacking-tracker/site/admin.html`

How-to: the [Ride Studio guide](https://profb-1111.github.io/ride-studio/site/guide/). This copy's own details and the pre-ride checklist: [SETUP.md](SETUP.md).

## How it works

```
GPSMAP i / inReach ──satellite──▶ Garmin servers (keep every ping)
                                        │  MapShare KML, ?d1=<ride start>
                                        ▼
Base Camp ──password──▶  Cloudflare Worker (worker/worker.js)  ◀── public map
 (routes, dates,          KV storage: rides, GPX routes,            (site/)
  photo folders)          archived tracks; Garmin proxy             Google Maps JS API
                                                                    Google Drive photos
```

- **Rides** have a name, a start date, a main route plus optional
  alternates, a Google Drive photo folder and an optional note.
- **Planned → live → archived.** A ride is live from its start date. Each
  visit asks the Worker for the whole ride; the Worker asks Garmin for
  every ping since the start (Garmin only returns history when given a
  date range). Nothing polls, so a late or missed request loses nothing.
  Archiving copies the pings into storage.
- **Timezones** come from each ping's position (`site/js/geo.js` with
  tz-lookup), so days and photo times follow the rider across timezone
  lines and daylight-saving changes.
- **Photos** are placed by EXIF capture time, interpolated between pings.
- **Days** are drawn in their own colours along the planned route; a
  focused day shows its GPS dots (tap for time, elevation, speed,
  heading, miles today and ridden so far) and an elevation profile.
- Browsers can't read Garmin's feed directly (no CORS header), which is
  one reason the Worker exists. It is locked to MapShare `EBsMap`; admin
  actions need the `ADMIN_PASSWORD` secret.

## Repository layout

| Path | What it is |
|---|---|
| `site/index.html`, `site/js/map-init.js`, `day-view.js`, `photos.js`, `zoom-controls.js` | Public map |
| `site/admin.html`, `site/js/admin.js` | Admin page |
| `site/js/geo.js` | GPX/KML parsing, route simplification, timezones |
| `worker/worker.js` | Cloudflare Worker: API, storage, Garmin proxy |
| `data/trips.json` | `feedProxy` (Worker URL) + the pre-backend July 2026 ride, kept for import and as a fallback |
| `data/trips/` | Static files of that July 2026 ride |

## Roadmap (not built)

- **Announcements:** messages sent from the device *to MapShare* already
  arrive in the feed with their text (`text` on each ping), so a reroute
  banner could come straight from the device.
- **Public message board** with replies from Base Camp; reaching the
  rider directly stays on Garmin's MapShare page.
- **Audio notes:** same pattern as photos (Drive folder, time-matched).

Design rule: *timestamped item → placed on the track by time → map layer
plus list, filterable by day.*
