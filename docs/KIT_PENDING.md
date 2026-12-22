# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.2.8 (Worker 3), release = 1d1fef5 (kit PR 24, 2026-12-21: topo lines in the logo and Studio home drawings, Workshop drag bar, list keeps its place, A-only tools, one-tap POI types, copying a place name, `/rides` reconnect check; tracker PRs 31–36 and the PR that wrote this), on Evan's go-ahead.
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

- Studio home, Today at a glance: a refresh circle on the weather uses the phone's position, so it works before the first ping (site/js/studio-home.js, site/studio.html, site/js/qtip.js, test/specs/studio-weather.spec.mjs). Web only.
- Workshop: "Merge another file" lists only the picked ride's files ("All rides" lists every file), and files split out of a ride's file stay on that ride (`site/js/routes-page.js`, `test/specs/workshop-merge-ride.spec.mjs`).
- **Go somewhere: Add to ride** (go.html, js/go.js, css/go.css, js/qtip.js, guide/everything.html): puts the chosen route straight on a ride, main or alternate, with Undo, and a copy in the Workshop's files for that ride (js/routes-page.js `takeFromGo`); signed-in devices only. No Worker change. Port by patch, bump the kit's cache name and `?v=` tags.
- Workshop: the map opens on the picked ride's main route (else its alternates, else its files here), and moves there when another ride is picked (`site/js/routes-page.js`, `test/specs/workshop-ride-view.spec.mjs`). Web only.
- **Feedback form: contact box** (`site/js/feedback-button.js`, its `?v=` tag on every page): optional "How can I reach you if I have questions?", private to Evan. Needs no change to riders' Workers, only Evan's own feedback Worker (`feedback-worker/feedback.js`), which he updates first. Web only.
