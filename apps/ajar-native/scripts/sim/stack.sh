#!/usr/bin/env bash
# The demo stack for the app on a Simulator: a fresh database, the built site with the browser tests' made-up people on 3108,
# and who is signed in on 3403. Keeps running until it is stopped. Needs .next/standalone, Postgres and Chromium.
#   PGURL_BASE=postgres://postgres@127.0.0.1:5432 bash apps/ajar-native/scripts/sim/stack.sh
set -euo pipefail
cd "$(dirname "$0")/../../../.."
export PORT=3108 DATABASE_URL="$PGURL_BASE/ajar_sim"
psql "$PGURL_BASE/postgres" -q -c "drop database if exists ajar_sim with (force)" -c "create database ajar_sim"
bash scripts/migrate.sh > /dev/null
rm -f tests/browser/.state.json
node --experimental-strip-types --no-warnings tests/browser/stack.mjs & site=$!; trap 'kill $site' EXIT
for _ in $(seq 1 120); do [ -s tests/browser/.state.json ] && break; sleep 1; done
node apps/ajar-native/scripts/sim/demo.mjs "$PWD"
