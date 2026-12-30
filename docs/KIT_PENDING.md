# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.2.11 (Worker 3), release = 0544426 (kit PR 47), released 2026-12-29 on Evan's go-ahead (tracker PRs 54–77: Ride at a glance with records and on the live map, rest days, Hide photos, numbered photo pins, album drag bar, Latest position, teleports, share page).
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

1. **Messages, kudos, photo votes, thoughts on the day, Rides page** (ride-studio issues 33, 40, 41). On Evan's tracker since PR 80 (2026-12-29); needs a **Worker Update** as well as a Web Update. Works with an older Worker: the new parts stay hidden.
   - Worker: the block "Messages, kudos and photo votes" plus its routes, `hidden`/`highlight`/`card` in `applyRideFields` and `saveRide`'s summary. Kit differences to settle: the public reads and posts must sit behind the viewer password on a private tracker; `RIDER_NAME` ("Evan") must be the rider's own name; iCloud photo ids as vote keys (last 12 letters and digits).
   - New files: `rides.html`, `css/rides.css`, `css/social.css`, `js/ride-list.js`, `js/social.js`, `js/messages.js`, `js/favorites.js`, `js/rides-page.js`, `js/admin-social.js`.
   - Changed: `index.html`, `album.html`, `admin.html`, `css/style.css`, `css/album.css`, `js/map-init.js`, `js/photos.js`, `js/album-page.js`, `js/admin.js`, `js/app.js` (Rides tab for followers), `js/feedback-button.js`, `sw-app.js`. `highlight` is a list of up to three photo ids. **Not for the kit:** the "New" strip for followers (`js/news.js`, `#news` in `index.html` and `album.html`, `.news` in `css/social.css`); after its last day it can be deleted here too. In the kit, `rides.html` also needs settings.js, the private-map gate and iCloud pictures.
2. **Update Worker button and setup guide**: already built for the kit, in kit PR 48 (draft, not released). One-tap maps and updates is setup step 7; every guide step pastes a value before copying the next one. At release: raise `version.json` and `WORKER_VERSION` together with item 1 and copy the guide pages to this repo's preview guide. Test it on a real kit copy first. Tests: `kit-one-tap.spec.mjs` and `update-worker.spec.mjs` with `RS_REPO` set. Riders on 1.2.11 or older see only `notes` and `workerNotes` before the Web Update (their Base Camp still says "paste"), so make this the FIRST line of `workerNotes`: "One-tap updates: a one-time setup of about 15 minutes, and you never paste code again. Tap Web and Worker Update, reload, and Base Camp takes you to the steps." After the reload the new Base Camp leads to `guide/one-tap.html#update`.
