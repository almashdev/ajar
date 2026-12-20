#!/usr/bin/env bash
# The database suite: a throwaway database, every migration, the kit's test helpers, then every db/tests/*.sql.
# Fails when any assertion failed. PGURL_BASE is a server you may create databases on (never a shared one).
set -euo pipefail
BASE="${PGURL_BASE:-postgres://postgres@127.0.0.1:55408}"
DB="ajar_test_$$"
cd "$(dirname "$0")/.."
# psql's own error lines can carry table values (DETAIL, literal): the CI log shows them hidden (scripts/mask-sql-errors.sed).
psql() { command psql "$@" 2> >(sed -E -f scripts/mask-sql-errors.sed >&2); }
psql "$BASE/postgres" -q -c "create database $DB"
trap 'psql "$BASE/postgres" -q -c "drop database if exists $DB with (force)"' EXIT
export DATABASE_URL="$BASE/$DB"
bash scripts/migrate.sh > /dev/null
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f node_modules/@almash/kit/src/sql/test-helpers.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "grant usage on schema test to anon, authenticated, service_role; grant execute on all functions in schema test to anon, authenticated, service_role"
for f in db/tests/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -o /dev/null -f "$f"; done
psql "$DATABASE_URL" -tAc "select suite || ': ' || name || coalesce(' (' || detail || ')', '') from test.results where not passed"
total=$(psql "$DATABASE_URL" -tAc "select count(*) from test.results"); bad=$(psql "$DATABASE_URL" -tAc "select count(*) from test.results where not passed")
echo "database suite: $total assertions, $bad failed"
[ "$bad" = 0 ] && [ "$total" -gt 0 ]
