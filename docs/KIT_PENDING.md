# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.2.9 (Worker 3), release = c0bcc85 (kit PR 26, 2026-12-22: Go somewhere Add to ride and black popup X, weather refresh circle, Workshop opens on the picked ride's route and merges only its files, feedback contact box; tracker PRs 38–43 and the PR that wrote this), on Evan's go-ahead.
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

- Workshop downloads on phones ask first: "Downloads folder" or "Pick a folder" (Android's folder screen refuses the main storage and Downloads folders). Computers and iPhones unchanged. Files: `site/js/routes-page.js`, `site/routes.html` (new `where-dlg`), `site/sw-app.js` cache name, `?v=` tag.
- At a glance after the day's riding: once tracking is turned off, or the day's recorded ride arrives from Garmin Connect / Ride with GPS, Today ends where the rider stopped ("Done for today") and Tomorrow starts there; riding on the same day puts both back to the plan. The page also refreshes when it's reopened. Web only (kit issue 28). Files: `site/js/studio-home.js`, `site/studio.html` `?v=` tag, `site/sw-app.js` cache name.
