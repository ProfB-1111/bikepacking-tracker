#!/usr/bin/env bash
# A rider's copy on the last release (or [from]: a commit) updates to a kit
# checkout by one tap, with the real update scripts. Usage: upgrade.sh KIT [from] [playwright options]
set -euo pipefail
KIT=$(cd "$1" && pwd); FROM="${2:-origin/release}"; shift; shift || true
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T/copy" "$T/bin" "$T/live/worker"
git -C "$KIT" archive "$FROM" | tar -x -C "$T/copy"
git -C "$KIT" archive --prefix=ride-studio-release/ -o "$T/kit.tgz" HEAD
cat > "$T/copy/site/settings.js" <<'S'
window.TRACKER_SETTINGS = {
  workerUrl: "https://ride-studio.testrider.workers.dev",
  mapshareId: "testrider",
};
S
git init -q --bare "$T/origin"
g() { git -C "$T/copy" -c user.name=t -c user.email=t@example.com "$@"; }
g init -q -b main; g remote add origin "$T/origin"; g add -A; g commit -qm "a rider's copy"; g push -q origin main
cp "$T/copy/worker/worker.js" "$T/live/worker/"
cd "$(dirname "$0")"
RS_REPO="$T/copy" UPGRADE_TO="$KIT" UPGRADE_TMP="$T" WORKER_REPO="$T/live" MOCK_PORT="${MOCK_PORT:-8795}" npx playwright test specs/kit-upgrade.spec.mjs --trace off --project=phone "$@"
