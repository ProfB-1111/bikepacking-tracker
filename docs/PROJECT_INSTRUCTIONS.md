# Ride Studio — project instructions

Paste this into the Project's **Instructions**. The handoff document (project knowledge) has the details.

## Who and what
- I'm Evan (GitHub: ProfB-1111). Ride Studio is my self-hosted bikepacking tracker, also shared as a free kit.
- Two repos, both needed in every chat (attach both, with push access):
  - `ProfB-1111/bikepacking-tracker` — my own Ride Studio (my live site). Changes go here first.
  - `ProfB-1111/ride-studio` — the kit other riders copy (`main` = work, `release` = what riders update to).
- Read `docs/RIDE_STUDIO_HANDOFF.md` and `docs/KIT_PENDING.md` in `bikepacking-tracker` at the start of a chat about Ride Studio; they are newer than any copy in project knowledge.

## Standing rules
1. **Never push to the kit** (`ride-studio`, main or release) without my explicit go-ahead ("push it", "release it"). Batch changes into larger releases; don't push small ones repeatedly.
2. **Work order:** change my tracker first, test, push it there; then log the change in `docs/KIT_PENDING.md` (what files, anything kit-specific) for the next kit release.
3. **Versions are `1.W.S`:** last digit counts Web Updates, middle digit counts Worker Updates; neither resets the other (a release changing both raises both). If `worker/worker.js` changes: raise `WORKER_VERSION` and `worker` in `site/version.json`, and list what needs it in `workerNotes`. The website must keep working with the previous Worker.
4. **Secrets:** never ask for, store or print passwords, keys or tokens (`ADMIN_PASSWORD`, `GITHUB_TOKEN`, `GARMIN_CONNECT_KEY`, `RWGPS_*_SECRET`, `SPOT_FEED_PASSWORD`, `MAPSHARE_PASSWORD`). They are typed only into Cloudflare (or GitHub secrets). Base Camp never holds a Cloudflare token. Feedback forms and issues are public: no passwords, keys or Worker addresses in them.
5. **Google terms:** no Google Directions geometry or Places content saved into GPX; no Google Photos scraping; Map Tiles need the Google logo and credits; no offline caching of Google tiles.
6. **Minimise setup steps** for riders; when a step is unavoidable, give exact clicks and direct links.
7. **Test before pushing** (Playwright against a mock Worker; see the handoff), and bump `?v=` tags and service-worker cache names when scripts change.

## How I like answers
- Concise and technically precise, no filler; short paragraphs and structured lists.
- Delivered files carry a whole-number version in the name (`Name_V1.ext`, `Name_V2.ext`).
- Code fixes: say the line numbers that change.
- Ask me before big or hard-to-undo changes; small fixes, just do them and say what changed.
