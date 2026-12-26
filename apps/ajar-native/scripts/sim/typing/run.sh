#!/usr/bin/env bash
# Types in the real app on the booted Simulator, sends one photo and opens a page again with the site gone (REQ-120). Runs after the kit's sim-look.mjs, which leaves the
# app installed and the Simulator on. Every part runs, also after a fault; the pictures go beside the tour's.
#   KIND=iphone|ipad|duo DUOCTL=<path> DATABASE_URL=<the demo stack's database> bash apps/ajar-native/scripts/sim/typing/run.sh <picture folder>
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$1"; out="$(cd "$1" && pwd)"; bad=0
who() { curl -fsS "http://127.0.0.1:3403/__person?who=$1" > /dev/null; }
listing="$(curl -fsS http://127.0.0.1:3403/__people | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).lister.find((p) => p.includes("listings/"))')"
photos() { psql "$DATABASE_URL" -Atqc "select count(*) from app.listing_photo where listing_id = '${listing##*/}' and status = 'ready'"; }
shape=''
# a busy Mac starts the tool slowly; a part that did nothing at all is started once more
export MAESTRO_DRIVER_STARTUP_TIMEOUT=300000
# Apple's own tool takes no picture of the Duo's screens, duoctl does
duo() { python3 "$DUOCTL" -d "$(xcrun simctl list devices booted -j | node -pe 'Object.values(JSON.parse(require("fs").readFileSync(0,"utf8")).devices).flat()[0].udid')" "$@"; }
fold() { duo "$1"; sleep 3; }
look() { if [ "$KIND" = duo ]; then duo screenshot "$1"; else xcrun simctl io booted screenshot "$1"; fi; }
part() { (cd "$out" && maestro test --no-ansi -e SHAPE="$shape" -e LISTING="$listing" -e TICK="$tick" "$here/$1.yaml" 2>&1 | tee /tmp/part.log; exit "${PIPESTATUS[0]}"); }
flow() { part "$1" || { ! grep -q '^Launch app .*COMPLETED' /tmp/part.log && part "$1"; } || { echo "::error::$KIND: $1 stopped"; look "$out/$1$shape-stopped.png"; maestro hierarchy > "$out/$1$shape-stopped.json" 2>/dev/null; bad=1; }; }
xcrun simctl ui booted appearance light
# where the photo picker has its tick: at the top right of the sheet, which is the whole width on a phone and in the middle on an iPad
case "$KIND" in ipad) tick=81%,31% ;; *) tick=90%,16% ;; esac
# the Duo types in the form folded first, then does everything opened wide
if [ "$KIND" = duo ]; then who lister; fold close; shape=-folded; flow form; shape=''; fold open; fi
who guest; flow chat; who lister; flow form
before="$(photos)"; flow photo; after="$(photos)"
echo "photos of the listing: $before before, $after after"; [ "$after" -eq $((before + 1)) ] || { echo "::error::$KIND: the photo did not arrive"; bad=1; }
broken="$(psql "$DATABASE_URL" -Atqc "select path || ': ' || left(message, 200) from app.site_error where kind = 'crash' or path like '/api/m/%' order by path")"
[ -z "$broken" ] || { echo "$broken"; echo "::error::$KIND: pages that did not open, in the tour or here (above)"; bad=1; }
# the calendar is opened once more with the site, then the site goes away and it opens from what the phone kept
xcrun simctl openurl booted ajar://account/calendar; sleep 8; kill $(lsof -tiTCP:3108 -sTCP:LISTEN); flow offline
find "$HOME/.maestro/tests" -name '*.png' \( -name 'typing-*' -o -name 'photo-*' -o -name 'no-signal-*' \) -exec cp {} "$out/" \;
exit $bad
