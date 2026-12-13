# Bikepacking Tracker

A self-hosted alternative to Garmin MapShare for long-distance bikepacking:
planned route, GPS breadcrumb trail, daily photos and a day-by-day view,
hosted free on GitHub Pages. Past trips stay viewable as archives.

**Live site:** `https://profb-1111.github.io/bikepacking-tracker/site/`

## How it works

```
inReach / GPSMAP i  ──satellite──▶  Garmin servers (keep full history)
                                          │  MapShare KML feed, ?d1=<trip start>
                                          ▼
Google My Maps (route) ──KML──▶  Cloudflare Worker  (worker/worker.js)
                                  KML → GeoJSON, CORS, 5-min cache
                                          │
Google Drive (photos) ───────────▶  Website (site/)  ◀── data/trips.json
                                    Google Maps JS API     data/trips/<id>/ (archives)
```

- **Nothing polls and nothing is stored while riding.** Each page load asks
  the Worker for the whole trip; the Worker asks Garmin for every ping
  since the trip's start date. A late or missed request loses nothing.
- Garmin's feed returns only the latest point unless a date range
  (`d1`, `d2`) is given. The Worker always sends one, splitting long
  trips into 7-day requests.
- Browsers can't read Garmin's feed directly (no CORS header), which is
  why the Worker exists. It is read-only and locked to MapShare `EBsMap`.
- Finished trips are frozen into `data/trips/<id>/` so they no longer
  depend on Garmin or the Worker.

## Repository layout

| Path | What it is |
|---|---|
| `site/` | The website (served by GitHub Pages from the repo root) |
| `data/trips.json` | Trip list, feed proxy URL, per-trip timezones |
| `data/trips/<id>/` | Archived trip: `track.geojson`, `route.geojson` |
| `worker/worker.js` | Cloudflare Worker: Garmin + My Maps → GeoJSON |
| `scripts/archive_trip.mjs` | Freezes a finished trip from a Garmin KML export |

## trips.json

```json
{
  "feedProxy": "https://bikepacking-feed.<account>.workers.dev",
  "defaultTrip": "2027-03-example",
  "trips": [
    {
      "id": "2027-03-example",
      "name": "Example Ride (Mar 2027)",
      "start": "2027-03-01T00:00Z",
      "end": "2027-03-20T00:00Z",
      "timezones": [{ "from": "2027-03-01T00:00Z", "offsetHours": -7, "label": "PDT" }],
      "route": { "myMapsId": "<My Maps mid>" },
      "track": { "live": true },
      "photosFolderId": "<optional Drive folder id>",
      "note": "<optional line shown under the trip name>"
    }
  ]
}
```

- `end` may be omitted while riding (the Worker then uses "now").
- `timezones`: one entry per offset change; each applies from its `from`
  instant until the next. Days and photo times use these, not the
  viewer's own timezone.
- Archived trips use `{ "file": "trips/<id>/route.geojson" }` and
  `{ "file": "trips/<id>/track.geojson" }` instead.
- Photos are taken from the trip's Drive folder (or the default one) and
  only shown if their EXIF time falls between `start` and `end`.

Setup and the pre-ride checklist are in [SETUP.md](SETUP.md).

## Roadmap (not built)

- **Announcements:** inReach messages sent *to MapShare* already arrive in
  the feed with their text (the Worker passes it through as `text`), so a
  "reroute" banner could come straight from the device, with no email
  parsing.
- **Public message board:** form → Google Apps Script → Sheet + email.
  Reaching the rider directly stays on Garmin's MapShare page.
- **Audio notes:** same pattern as photos (Drive folder, time-matched).
- **Backend app:** reply to comments, update routes from the road.

Design rule for all of these: *timestamped item → matched to the track by
time → map layer + list, filterable by day.*
