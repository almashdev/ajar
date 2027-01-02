#!/usr/bin/env bash
# Films the real app at work on the booted Simulator: one job for the renter, the lister and each staff desk (REQ-120). Runs after the kit's sim-look.mjs,
# which leaves the app installed and the Simulator on. Each film starts when the app is up; a job that stopped is named and its picture kept.
#   DATABASE_URL=<the demo stack's database> bash apps/ajar-native/scripts/sim/films/run.sh <folder>
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$1"; out="$(cd "$1" && pwd)"; bad=0
export MAESTRO_DRIVER_STARTUP_TIMEOUT=300000
id="$(xcrun simctl list devices booted -j | node -pe 'Object.values(JSON.parse(require("fs").readFileSync(0,"utf8")).devices).flat()[0].udid')"
request="$(psql "$DATABASE_URL" -Atqc "select id from app.rent_request where number = 'AJ-10001'")"
xcrun simctl ui "$id" appearance light
xcrun simctl privacy "$id" grant photos rent.ajar.app
xcrun simctl addmedia "$id" "$here/../pics/drill.jpg" || echo 'the drill photo did not go into the library'
once() { # once <film>
  curl -fsS "http://127.0.0.1:3403/__person?who=$2" > /dev/null; : > /tmp/film.log
  (cd "$out" && exec maestro test --no-ansi -e REQUEST="$request" "$here/$1.yaml") > /tmp/film.log 2>&1 & local job=$! cam='' level=100
  while kill -0 $job 2> /dev/null; do
    if [ -z "$cam" ] && grep -q 'Launch app .*COMPLETED' /tmp/film.log; then xcrun simctl io "$id" recordVideo --codec h264 --force "$out/$1.mp4" > /dev/null 2>&1 & cam=$!; fi
    # the recorder writes a picture only when the screen changes, and the last one late: a page that stands still was missing from the film
    level=$((199 - level)); xcrun simctl status_bar "$id" override --batteryLevel $level
    sleep 0.5
  done
  wait $job; local rc=$?; [ -z "$cam" ] || { kill -INT $cam; wait $cam 2> /dev/null; }
  cat /tmp/film.log; return $rc
}
film() { # film <name> <role>: once more when the tool itself never started the app. FILMS="a,b" records only those
  case ",${FILMS:-$1}," in *",$1,"*) ;; *) return ;; esac
  once "$1" "$2" || { ! grep -q 'Launch app .*COMPLETED' /tmp/film.log && once "$1" "$2"; } || { echo "::error::$1 stopped"; xcrun simctl io "$id" screenshot "$out/$1-stopped.png"; maestro hierarchy > "$out/$1-stopped.json" 2> /dev/null; bad=1; }
}
film renter-asks renter; film lister-answers lister; film renter-signs renter
film support support; film trust-safety trust_safety; film finance finance; film marketing marketing; film admin admin; film lister-adds lister
exit $bad
