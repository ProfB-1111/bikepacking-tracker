# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.2.11 (Worker 3), release = 0544426 (kit PR 47), released 2026-12-29 on Evan's go-ahead (tracker PRs 54–77: Ride at a glance with records and on the live map, rest days, Hide photos, numbered photo pins, album drag bar, Latest position, teleports, share page).
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

1. **Messages, kudos, photo votes, thoughts on the day, Rides page** (ride-studio issues 33, 40, 41). Live on Evan's tracker since 2026-12-29 (PRs 80, 82). Needs a **Worker Update** as well as a Web Update. Works with an older Worker: the new parts stay hidden.
   - Worker: the block "Messages, kudos and photo votes" plus its routes, `hidden`/`highlight`/`card` in `applyRideFields` and `saveRide`'s summary. Kit differences to settle: the public reads and posts must sit behind the viewer password on a private tracker; `RIDER_NAME` ("Evan") must be the rider's own name; iCloud photo ids as vote keys (last 12 letters and digits).
   - New files: `rides.html`, `css/rides.css`, `css/social.css`, `js/ride-list.js`, `js/social.js`, `js/messages.js`, `js/favorites.js`, `js/rides-page.js`, `js/thoughts.js` (the rider's thoughts on the day: on `studio.html` under today's card, for a finished ride in Base Camp), `js/admin-social.js`.
   - Changed: `index.html`, `album.html`, `admin.html`, `css/style.css`, `css/album.css`, `js/map-init.js`, `js/photos.js`, `js/album-page.js`, `js/admin.js`, `studio.html`, `js/studio-home.js` (thoughts; opens with no signal too), `js/app.js` (Rides tab for followers), `js/feedback-button.js`, `sw-app.js`. `highlight` is a list of up to three photo ids. The ride's name on the map and album leads to `rides.html` with a "Past rides" button (`.rides-link`; not in the followers' app, which has the tab). **Not for the kit:** the "New" strip for followers (`js/news.js`, `#news` in `index.html` and `album.html`, `.news` in `css/social.css`); after its last day it can be deleted here too. In the kit, `rides.html` also needs settings.js, the private-map gate and iCloud pictures.
2. **Update Worker button** (`.github/workflows/update-worker.yml`, `scripts/update-worker.mjs`; Base Camp → Worker update: `admin.html`, `js/admin.js`; Worker `/admin/update-worker`). Kit differences to settle: the Worker's name and address come from `site/settings.js` (not fixed in the workflow); run it after "Get Ride Studio updates" (`workflow_run`) so one tap does both; `buildMaps` already takes a workflow name there; `update.yml` can't add workflow files, so existing riders add `update-worker.yml` themselves once.
