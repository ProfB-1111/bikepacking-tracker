# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.2.10 (Worker 3), release = f866ecf (kit PR 32), released 2026-12-26 on Evan's go-ahead (tracker PRs 45–52: Workshop download question on Android, planner opens from its saved copy, live map opens on the rider, At a glance after the day's riding, photo spots, Screenshot this page).
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

- Bottom tabs light up as soon as they're tapped, before the page loads (ride-studio issue 39). Files: `site/js/app.js`, its `?v=` tag on every page, `site/sw-app.js` cache name.
- Photo album opens on the newest photo (all days; one picked day still opens at its start) (issue 35). Its ‹ › buttons now say "Backward in time" and "Forward in time". Files: `site/js/album-page.js`, `site/album.html`, `site/css/album.css`, `?v=` tags.
- Photo pop-up on the live map: sized from the map on the screen so Google never cuts it off; two named buttons under the photo, "Backward in time" and "Forward in time"; when it was taken sits in the pop-up's top row (issues 38 and 43). Files: `site/js/photos.js`, `site/css/style.css`, `?v=` tags. Check the kit's free map pop-up too.
- "Needs you": a waiting ride links to its "Days and recorded tracks" in Base Camp, as "Add it" (issue 36). Files: `site/js/studio-home.js`, `site/js/admin.js`, `site/admin.html`, `?v=` tags.
- Planner: the bar between map and profile leaves both as they are, zoomed or moved; only straight after Fit A–B is A–B kept framed. Full screen and turning the phone keep the profile's zoom too. Files: `site/plan/plan.js`, `site/plan/sw.js`, `?v=` tag.
- Studio home, Ride at a glance: new look, plus highest point, longest day, most climbing in a day, and the average day's distance and climbing (finished riding days only; no rest days, not today until it's done). Also on finished rides; upcoming rides get the route's highest point (issue 37; top speed left out). Files: `site/studio.html`, `site/js/studio-home.js`, `site/js/qtip.js`, `?v=` tags, `site/sw-app.js` cache name.
- "Screenshot this page" is much quicker: it skips everything off the screen (it used to download every photo in the ride's list again), fetches its tool when the form opens, and leaves the form open with "Taking the screenshot…" showing (issue 38). Files: `site/js/feedback-button.js`, its `?v=` tag on every page, `site/sw-app.js` cache name.
- Rest day: tap today's square in Studio's calendar to mark today as a rest day, or undo it. Tomorrow starts from there, the finish date follows, and the live map's status and day list say "Rest day". Riding over 2 km that day makes it a riding day again by itself. No Worker change: kept in the ride's `excluded` list as a 1 ms range labelled "Rest day YYYY-MM-DD" that hides nothing. For the kit, check it on a private map too (reading the ride needs the view key). Files: `site/js/progress.js`, `site/js/studio-home.js`, `site/studio.html`, `site/js/map-init.js`, `site/js/day-view.js`, `site/js/admin.js`, `site/css/style.css`, `?v=` tags, `site/sw-app.js` cache name.
- Studio's calendar squares show each riding day's distance and climbing (day number in the corner), same size as before, with a line under the calendar saying what the numbers are. Files: `site/js/studio-home.js`, `site/studio.html`, `site/sw-app.js` cache name.
