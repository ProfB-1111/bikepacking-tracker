# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.2.7 (Worker 3), release = 98b2765 (kit PR 23, 2026-12-21: Workshop phone tools from tracker PRs 22–29), on Evan's go-ahead.
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

- **Workshop: copy a Google place's name (tracker, 2026-12-21).** On a phone, selecting a whole place name in Google's info card (tap a shop/park on the map) lost the phone's Copy menu. `routes.css`: `#map .gm-style-iw-c, #map .gm-style-iw-c * { touch-action: auto; user-select: text }`; `routes-page.js`: `inCard()` — the map's long press and `quickPoi` skip the card, and a capture `contextmenu` listener on `#map` stops the event inside the card from reaching Google. Kit: copy, bump `?v=` + `rs-app-vN`. Test: last one in `workshop-fullscreen.spec.mjs`.
- **Studio home reconnect (tracker fix, 2026-12-20).** `site/js/studio-home.js`: the "signal is back" retry now checks `/rides` instead of `/config`; `/config` is only fetched when `window.trackerUnlock` exists (private maps). The kit wasn't broken (its Worker has `/config`), so porting is only to keep the two copies in step: check that `/rides` passes the viewer key on a private kit (viewkey.js adds it to fetch). If ported: bump the kit's `rs-app-vN` and the `studio-home.js?v=` tag.
