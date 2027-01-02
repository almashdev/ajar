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
id="$(xcrun simctl list devices booted -j | node -pe 'Object.values(JSON.parse(require("fs").readFileSync(0,"utf8")).devices).flat()[0].udid')"
duo() { python3 "$DUOCTL" -d "$id" "$@"; }
fold() { duo "$1"; sleep 3; }
look() { if [ "$KIND" = duo ]; then duo screenshot "$1"; else xcrun simctl io booted screenshot "$1"; fi; }
part() { (cd "$out" && maestro test --no-ansi -e SHAPE="$shape" -e LISTING="$listing" -e TICK="$tick" "$here/$1.yaml" 2>&1 | tee /tmp/part.log; exit "${PIPESTATUS[0]}"); }
flow() { part "$1" || { ! grep -q '^Launch app .*COMPLETED' /tmp/part.log && part "$1"; } || { echo "::error::$KIND: $1 stopped"; look "$out/$1$shape-stopped.png"; maestro hierarchy > "$out/$1$shape-stopped.json" 2>/dev/null; bad=1; }; }
xcrun simctl ui booted appearance light
# where the photo picker has its tick: at the top right of the sheet, which is the whole width on a phone and in the middle on an iPad
case "$KIND" in ipad) tick=81%,31% ;; *) tick=90%,16% ;; esac
# how many answers the made-up site gave in the chat: the picture waits for the answer itself, not for some seconds
answers() { psql "$DATABASE_URL" -Atqc "select count(*) from app.chat_message where sender in ('ai', 'staff')"; }
answered() { for _ in $(seq 30); do [ "$(answers)" -gt "$1" ] && { sleep 3; look "$out/typing-chat-answer.png"; return; }; sleep 2; done; echo "::error::$KIND: the chat gave no answer"; bad=1; }
# an OPENED Duo: Maestro can neither touch nor see it, the kit's finger can (bin/sim-hand.mjs). open_at starts the app new, so no keyboard of the last step is up
open_at() { xcrun simctl launch --terminate-running-process "$id" rent.ajar.app > /dev/null; sleep 9; xcrun simctl openurl "$id" "ajar://$1"; sleep 5; }
hand() { node node_modules/@almash/kit/bin/sim-hand.mjs --id "$id" --bundle rent.ajar.app --out "$out" --opened "$1" || { look "$out/hand-stopped-$SECONDS.png"; bad=1; }; }
if [ "$KIND" = duo ]; then
  # the form folded first, then everything opened wide
  who lister; fold close; shape=-folded; flow form; fold open; duo rotate landscape; sleep 2
  who guest; open_at chat; was="$(answers)"; hand '[["type","Your message","Can I rent a drill for two days?","typing-chat"],["tap","Send"],["tap","Allow and send"]]'; answered "$was"
  who lister; open_at "$listing"; hand '[["type","My rental terms (optional)","Bring it back clean and dry","typing-form-long-field-opened"]]'
  # closed and opened twice with the words typed and not saved: they stay, and the app stays open (an app closed by itself here until kit 0.121.16)
  for _ in 1 2; do fold close; fold open; done; duo rotate landscape; sleep 2; hand '[["shot","typed-and-folded-twice"]]'
  # the list of a page's parts cuts a long value: "Bring it back clea..."
  grep -q 'Bring it back clea' "$out/typed-and-folded-twice.txt" || { echo "::error::$KIND: the typed words are gone after closing and opening the phone"; bad=1; }
  open_at "$listing"; hand '[["type","Old price for clearance (optional)","120","typing-form-lowest-field-opened"]]'
  xcrun simctl privacy "$id" grant photos rent.ajar.app; before="$(photos)"; open_at "$listing"; hand '[["press","Choose photos"],["photo","photo-library"]]'
  for _ in $(seq 30); do [ "$(photos)" -gt "$before" ] && break; sleep 2; done; look "$out/photo-in-the-listing.png"
else
  was="$(answers)"; who guest; flow chat; answered "$was"; who lister; flow form; before="$(photos)"; flow photo
fi
after="$(photos)"; echo "photos of the listing: $before before, $after after"; [ "$after" -eq $((before + 1)) ] || { echo "::error::$KIND: the photo did not arrive"; bad=1; }
broken="$(psql "$DATABASE_URL" -Atqc "select path || ': ' || left(message, 200) from app.site_error where kind = 'crash' or path like '/api/m/%' order by path")"
[ -z "$broken" ] || { echo "$broken"; echo "::error::$KIND: pages that did not open, in the tour or here (above)"; bad=1; }
# the calendar is opened once more with the site, then the site goes away and it opens from what the phone kept
xcrun simctl openurl booted ajar://account/calendar; sleep 8; kill $(lsof -tiTCP:3108 -sTCP:LISTEN)
if [ "$KIND" = duo ]; then open_at account/calendar; hand '[["see","Weak or no signal"],["shot","no-signal-page-opened-before"]]'; else flow offline; fi
# the app's own crash reports of this run; Apple's helpers crash on a busy Mac too, and those are not ours
crashed="$(ls "$HOME/Library/Logs/DiagnosticReports" 2> /dev/null | grep '^Ajar.*\.ips$')"
[ -z "$crashed" ] || { echo "$crashed"; echo "::error::$KIND: the app closed by itself"; cp "$HOME/Library/Logs/DiagnosticReports/"Ajar*.ips "$out/"; bad=1; }
find "$HOME/.maestro/tests" -name '*.png' \( -name 'typing-*' -o -name 'photo-*' -o -name 'no-signal-*' \) -exec cp {} "$out/" \;
exit $bad
