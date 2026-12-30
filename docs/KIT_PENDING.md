# Kit changes waiting for Evan's go-ahead (docs/KIT_PENDING.md)

Rule (Evan, 2026-12-20): nothing goes to the kit until Evan says it's release time. Batch changes into larger releases. Changes go to Evan's tracker first and are listed here.

Versions: 1.W.S — last digit = Web Updates, middle digit = Worker Updates (see MAINTAINING.md).

The kit is at 1.3.14 (Worker 4), release = 6746715 (kit PR 52), released 2026-12-30 on Evan's go-ahead (one Update button, green Up to date). Before that 1.3.13, 85432a4 (kit PR 49) (Base Camp under the gear, automatic token check in the guide). Before that 1.3.12, d81f1e4 (kit PR 48) on Evan's go-ahead (messages, kudos, photo votes, thoughts on the day, Past rides, Show in Rides; Update Worker button; setup guide in paste-first order). Kit-only: the rider's own name (Base Camp → Messages, KV `rider`, `/admin/rider`). Tracker-only: the "New" strip (`js/news.js`).
Evan's tracker keeps a preview copy of the guide and share page (site/guide/, get/): update it when the kit's guide changes.

## Waiting to go to the kit

- Live map's Messages on phones: the newest five (or the picked day's), nothing to scroll inside, and "See all messages" full screen by day (`js/messages.js`, `css/social.css`, `index.html`). Computers unchanged. No Worker change.
- Base Camp's Messages: the last five, and a window with all of them to delete with Undo (`js/admin-social.js`, `js/admin.js` keepalive on deletes, `.so-*` styles in `admin.html`). No Worker change.
- Share page and guide: messages, kudos, thoughts on the day, photo votes and Past rides, with new pictures (followers' section, "Everything it can do", the guide's Everything page). Files: `get/index.html`, `get/shots/`, `site/guide/everything.html`. Page address unchanged. Ready as kit PR 51, to be released together with kit PR 50 (shorter setup). PR 51 also has the new setup time and steps, which the preview copy here gets at the release. "A computer is recommended for setup, but it can be done on a phone" is in both.
- How to page (`guide/how-to.html`, `js/how-to.js`, `css/guide.css`), a shorter Base Camp list with MapShare under Your accounts, and links to How to from the update card and the token reminder. Ready on kit branch `claude/project-thread-s4pikh`, built on kit PR 50. The kit's `how-to.html` has its own jobs: don't copy this tracker's. Evan looks at it here first; then he says whether it joins PRs 50 and 51 or waits. Before that release: `guide/change.html` becomes a redirect to How to. No Worker change.
- Edit rides in Base Camp: a button in place of the daily plan tile opens a list of every ride (riding now first), and the daily plan is part of a ride's settings, saved with them (`admin.html`, `js/admin.js`). Studio's "Set a daily plan" and its "?" texts lead there (`js/studio-home.js`, `js/ride-glance.js`, `js/qtip.js`, `studio.html`). No Worker change. With the release, also change the guide's Everything page and the share page: the daily plan moves from Base Camp to the ride's settings, words and picture (`basecamp-plan.jpg`).
