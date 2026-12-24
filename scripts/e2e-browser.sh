#!/usr/bin/env bash
# The browser end-to-end run (Playwright, 375 and 1440, with axe) on a fresh database against the production build.
# Needs a built app (.next/standalone) and Chromium (npx playwright install chromium). CI runs it after the full check.
#   PGURL_BASE=postgres://postgres@127.0.0.1:55408 PORT=3108 bash scripts/e2e-browser.sh [playwright args]
set -euo pipefail
cd "$(dirname "$0")/.."
BASE="${PGURL_BASE:-postgres://postgres@127.0.0.1:55408}"; export PORT="${PORT:-3108}"; DB="ajar_browser_$$"
psql "$BASE/postgres" -q -c "create database $DB"
trap 'psql "$BASE/postgres" -q -c "drop database if exists $DB with (force)"' EXIT
DATABASE_URL="$BASE/$DB" bash scripts/migrate.sh > /dev/null
psql "$BASE/postgres" -q -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'ajar_app_e2e') then create role ajar_app_e2e login in role service_role; end if; end \$\$" -c "alter role ajar_app_e2e password 'e2e-app-pw'"
APP_DATABASE_URL="$(echo "$BASE" | sed -E 's#//[^@]*@#//ajar_app_e2e:e2e-app-pw@#')/$DB" DATABASE_URL="$BASE/$DB" npx playwright test "$@"
