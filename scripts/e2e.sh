#!/usr/bin/env bash
# The end-to-end run on a fresh database against the production build (tests/e2e/run.mjs).
set -euo pipefail
cd "$(dirname "$0")/.."
BASE="${PGURL_BASE:-postgres://postgres@127.0.0.1:55408}"; PORT="${PORT:-3108}"; DB="ajar_e2e_$$"
psql "$BASE/postgres" -q -c "create database $DB"
trap 'psql "$BASE/postgres" -q -c "drop database if exists $DB with (force)"' EXIT
DATABASE_URL="$BASE/$DB" bash scripts/migrate.sh > /dev/null
# the app connects as a login role that only has the server role's rights (no superuser, no BYPASSRLS), as on the server
psql "$BASE/postgres" -q -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'ajar_app_e2e') then create role ajar_app_e2e login in role service_role; end if; end \$\$"
APP_DATABASE_URL="$(echo "$BASE" | sed -E 's#//[^@]*@#//ajar_app_e2e@#')/$DB" DATABASE_URL="$BASE/$DB" PORT="$PORT" node --experimental-strip-types --no-warnings tests/e2e/run.mjs
APP_DATABASE_URL="$(echo "$BASE" | sed -E 's#//[^@]*@#//ajar_app_e2e@#')/$DB" DATABASE_URL="$BASE/$DB" PORT="$PORT" node --no-warnings tests/e2e/live.mjs
