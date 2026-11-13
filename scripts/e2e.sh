#!/usr/bin/env bash
# The end-to-end run on a fresh database against the production build (tests/e2e/run.mjs).
set -euo pipefail
cd "$(dirname "$0")/.."
BASE="${PGURL_BASE:-postgres://postgres@127.0.0.1:55408}"; PORT="${PORT:-3108}"; DB="ajar_e2e_$$"
psql "$BASE/postgres" -q -c "create database $DB"
trap 'psql "$BASE/postgres" -q -c "drop database if exists $DB with (force)"' EXIT
DATABASE_URL="$BASE/$DB" bash scripts/migrate.sh > /dev/null
DATABASE_URL="$BASE/$DB" PORT="$PORT" node --experimental-strip-types --no-warnings tests/e2e/run.mjs
