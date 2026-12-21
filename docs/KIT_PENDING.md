# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.1.2 (Worker 2), commit aba2b80, main = release, pushed 2026-12-20 19:02 KST on Evan's go-ahead.
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

- **Workshop elevation profile on phones (tracker 1.2.7, 2026-12-21).** `site/css/routes.css` (phone `@media (max-width: 899px)` block): `.mapcol { min-height: auto }` and `.map-wrap { min-height: 150px }`, so the profile no longer spills over the file list. Also the header: `routes.html` wraps Add files + (New POI file + mi/km) in `.wbar-row` / `.wbar-grp` so mi/km sits right of New POI file, and a `max-width: 480px` block tightens the header buttons so that row fits on 390 px+ phones (saves one row). Also a full-screen map button (`#btn-full`, `.map-btn` in `routes.css`, `setFull` in `routes-page.js` start-up; same as the planner's): Google top right, under the layers button on free (Leaflet) maps; `#map` gets `isolation: isolate` so the button sits above Leaflet's controls. Kit: same HTML, CSS and JS, bump `routes-page.js?v=` too, bump `routes.css?v=` in `routes.html` and the kit's `rs-app-vN`; web-only, so kit 1.2.7. Test: `test/specs/workshop-profile-phone.spec.mjs`.
- **Studio home reconnect (tracker fix, 2026-12-20).** `site/js/studio-home.js`: the "signal is back" retry now checks `/rides` instead of `/config`; `/config` is only fetched when `window.trackerUnlock` exists (private maps). The kit wasn't broken (its Worker has `/config`), so porting is only to keep the two copies in step: check that `/rides` passes the viewer key on a private kit (viewkey.js adds it to fetch). If ported: bump the kit's `rs-app-vN` and the `studio-home.js?v=` tag.
