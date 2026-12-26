# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.2.9 (Worker 3), release = c0bcc85 (kit PR 26, 2026-12-22: Go somewhere Add to ride and black popup X, weather refresh circle, Workshop opens on the picked ride's route and merges only its files, feedback contact box; tracker PRs 38–43 and the PR that wrote this), on Evan's go-ahead.
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

- Workshop downloads on phones ask first: "Downloads folder" or "Pick a folder" (Android's folder screen refuses the main storage and Downloads folders). Computers and iPhones unchanged. Files: `site/js/routes-page.js`, `site/routes.html` (new `where-dlg`), `site/sw-app.js` cache name, `?v=` tag.
- Planner opens from its saved copy first, then updates (ride-studio issue 27): page, rides, routes and saved maps show at once on a weak signal; Google's map takes over once Google answers; "The planner has an update" note to reload. Files: `site/plan/plan.js`, `site/plan/sw.js`, `site/plan/index.html` (`?v=`). For the kit, also: `start()` waits for `/config` (Google key, viewer password) with no time limit before showing anything. With a saved ride list, show it first and ask `/config` behind it; the refreshes must wait for the viewer password.
