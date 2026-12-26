# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.2.9 (Worker 3), release = c0bcc85 (kit PR 26, 2026-12-22: Go somewhere Add to ride and black popup X, weather refresh circle, Workshop opens on the picked ride's route and merges only its files, feedback contact box; tracker PRs 38–43 and the PR that wrote this), on Evan's go-ahead.
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

- Workshop downloads on phones ask first: "Downloads folder" or "Pick a folder" (Android's folder screen refuses the main storage and Downloads folders). Computers and iPhones unchanged. Files: `site/js/routes-page.js`, `site/routes.html` (new `where-dlg`), `site/sw-app.js` cache name, `?v=` tag.
- Planner opens from its saved copy first, then updates (ride-studio issue 27): page, rides, routes and saved maps show at once on a weak signal; Google's map takes over once Google answers; "The planner has an update" note to reload. Files: `site/plan/plan.js`, `site/plan/sw.js`, `site/plan/index.html` (`?v=`). For the kit, also: `start()` waits for `/config` (Google key, viewer password) with no time limit before showing anything. With a saved ride list, show it first and ask `/config` behind it; the refreshes must wait for the viewer password.
- Live map during a ride opens on the rider: on the move, today's ride (up to 40 km back) and 10–25 km of route ahead; at camp or with no recent position, the whole latest day (plus the day before while today is under 5 km). Follows each new position until the map is touched, and again after 30 min away from the page. Before the first position, and for upcoming and finished rides, the whole route. Files: `site/js/map-init.js`, `site/index.html` (`?v=`).
- Photos: the recorded activity is picked up while the live map is open; photos Google Drive gives no time for use the time in their file name; a spot is exact when the rider stayed put (within 300 m) between two positions. Files: `site/js/photos.js`, `site/js/map-init.js`, `?v=` tags in `index.html` and `album.html`. No Worker change.
- Feedback form's "Screenshot this page" on the live map and guide: html2canvas-pro 2.6.6 from jsDelivr instead of html2canvas. Files: `site/js/feedback-button.js`, its `?v=` tag on every page.
- At a glance after the day's riding: once tracking is turned off, or the day's recorded ride arrives from Garmin Connect / Ride with GPS, Today ends where the rider stopped ("Done for today") and Tomorrow starts there; riding on the same day puts both back to the plan. The page also refreshes when it's reopened. Web only (kit issue 28). Files: `site/js/studio-home.js`, `site/studio.html` `?v=` tag, `site/sw-app.js` cache name.
- Photos taken during a break in the recording (a ferry; longer than 75 minutes or four intervals) say "approximate" unless within 2 km of a recorded point; if the photo has its own GPS that the rider could have reached in the time, it's pinned there instead (ride-studio issues 30 and 31). Files: `site/js/photos.js`, `?v=` tags in `index.html` and `album.html`. No Worker change.
- Live map on phones: scrolling the page past the elevation profile (say, to the Feedback button) no longer zooms the map back out; sideways drags and pinches on the profile still move it. Files: `site/js/profile.js`, `?v=` tag.
- Feedback form's "Screenshot this page": Google's map buttons and logo come out right. Files: `site/js/feedback-button.js`, its `?v=` tag on every page.
