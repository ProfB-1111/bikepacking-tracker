# This Ride Studio's setup

How-to for everything (setup steps, optional extras, updating, what each page
does) is in the **Ride Studio guide**:
<https://profb-1111.github.io/ride-studio/site/guide/>
(Base Camp → Help and setup guide). This file only records what's specific to
this copy.

## Addresses

- Ride Studio (bookmark): `https://profb-1111.github.io/bikepacking-tracker/site/studio.html`
- Public map: `https://profb-1111.github.io/bikepacking-tracker/site/`
- Worker: `https://bikepacking-feed.benej435.workers.dev` (Cloudflare Worker `bikepacking-feed`)
- Storage: Workers KV namespace `bikepacking-rides`, bound as `RIDES`
- Offline maps: built into this repo's `offline-maps` release by the GitHub workflow

## Feedback Worker (for the Ride Studio kit)

- Cloudflare Worker `ride-studio-feedback` (`feedback-worker/feedback.js`, setup in `feedback-worker/README.md`)
- KV binding `FEEDBACK`; secret `GITHUB_TOKEN` (fine-grained, ride-studio repo, Issues: read and write)
- **The token expires on 2026-12-20 + 1 year (2027-12-20).** Make a new one before then and replace the secret; until you do, the Feedback button falls back to the GitHub form.

## Before each ride: Garmin checklist

Most failures happen here, not on the website.

- [ ] Device is on the Garmin Explore account that owns MapShare `EBsMap`, with an active subscription.
- [ ] MapShare is **on** (Explore → Social). If it has a password, `MAPSHARE_PASSWORD` in the Worker matches it.
- [ ] Tracking interval set (10 min recommended; 0 sends nothing), and the same number in the ride's GPS interval.
- [ ] Satellite tracking turned **on** in the device menu when riding: being powered on is not enough.
- [ ] Send one tracking point and check the ride's banner (Workshop → Edit this ride) says "Live: … pings, last one … ago".
- [ ] **Turn tracking off on the device when you stop for the day.** The map then says "Done riding for today" and checks less often until tracking comes back on.
