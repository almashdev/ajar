#!/usr/bin/env bash
# The kit's SQL templates, applied to an empty database and checked (npm run test:sql).
#
#   KIT_TEST_PGURL=postgres://postgres@127.0.0.1:5432/postgres packages/kit/bin/test-sql.sh
#
# The URL is a superuser on a server you already run: the script makes the roles (anon, authenticated, service_role,
# kit_owner) when missing and a database kit_test, which it drops first. The database is a PLAIN one on purpose: no
# default privileges, so a template that forgets a grant or a revoke fails here even though the Almash server's
# defaults (infra/pg/create-db.sql.tmpl) would hide it. Assertions never abort; the summary lists every failure.
set -euo pipefail

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SQL="$KIT/src/sql"
DB="${KIT_TEST_DB:-kit_test}"
ADMIN_URL="${KIT_TEST_PGURL:?set KIT_TEST_PGURL to a superuser URL, for instance postgres://postgres@127.0.0.1:5432/postgres}"
DB_URL="${ADMIN_URL%/*}/$DB"
run() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }

echo "== roles and database"
run "$ADMIN_URL" <<SQL
set client_min_messages = warning;
drop database if exists $DB;
do \$\$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role', 'kit_owner'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
  end loop;
end \$\$;
create database $DB owner kit_owner;
SQL
run "$DB_URL" -c "alter database $DB set timezone to 'UTC'" -c "revoke all on schema public from public" \
              -c "grant usage on schema public to anon, authenticated, service_role"

echo "== templates (each one transaction, as the owner, in the order of the README)"
for t in platform door signals alerts telephony gsc payments helcim manual-payout booking esign learn bug-report chat guide-me photo-render investor-portal checkins steps site-errors self-heal crawl-watch admin-email-quiet; do
  echo "   $t.sql.tmpl"
  sed -e 's/{{BUSINESS}}/kit/g' -e 's/{{SCHEMA_VERSION}}/1/g' -e 's/{{USERS_TABLE}}/app.staff/g' \
      -e 's/{{STAFF_TABLE}}/app.staff/g' -e 's/{{STAFF_ACTIVE}}/s.active/g' -e "s/{{STAFF_ADMIN}}/(s.owner or s.role = 'admin')/g" "$SQL/$t.sql.tmpl" \
    | { [ "$t" = crawl-watch ] && cat "$SQL/patch-fn.sql.tmpl" -; [ "$t" = crawl-watch ] || cat; } \
    | run "$DB_URL" -1 -c "set role kit_owner" -f - >/dev/null
done

echo "== upgrade-grants.sql.tmpl on top (the migration for older databases must change nothing here)"
run "$DB_URL" -1 -c "set role kit_owner" -c "set client_min_messages = warning" -f "$SQL/upgrade-grants.sql.tmpl" >/dev/null

echo "== upgrade-email-routing.sql.tmpl on top, twice (it must change nothing here and be safe to repeat)"
for n in 1 2; do run "$DB_URL" -1 -c "set role kit_owner" -c "set client_min_messages = warning" -f "$SQL/upgrade-email-routing.sql.tmpl" >/dev/null; done
echo "== upgrade-email-ses-only.sql.tmpl on top, twice (kit 0.3.0: marketing may go through SES)"
for n in 1 2; do run "$DB_URL" -1 -c "set role kit_owner" -c "set client_min_messages = warning" -f "$SQL/upgrade-email-ses-only.sql.tmpl" >/dev/null; done

echo "== upgrade-email-routing.sql.tmpl on an outbox as kit 0.1.1 made it (database ${DB}_old)"
OLD_URL="${ADMIN_URL%/*}/${DB}_old"
run "$ADMIN_URL" -c "set client_min_messages = warning" -c "drop database if exists ${DB}_old" -c "create database ${DB}_old owner kit_owner"
run "$OLD_URL" -1 -c "set role kit_owner" -c "set client_min_messages = warning" -f "$SQL/tests/fixtures/outbox-0.1.1.sql" -f "$SQL/upgrade-email-routing.sql.tmpl" -f "$SQL/tests/fixtures/outbox-0.1.1-check.sql" >/dev/null
run "$ADMIN_URL" -c "drop database ${DB}_old"

echo "== tests (a failed assertion prints a WARNING line and is listed in the summary)"
run "$DB_URL" -f "$SQL/test-helpers.sql" >/dev/null
for f in "$SQL"/tests/[0-9]*.sql; do
  echo "   $(basename "$f")"
  run "$DB_URL" -f "$f" >/dev/null
done

echo "== summary"
psql -X -q -At "$DB_URL" -c "select format('%s: %s passed, %s failed', suite, count(*) filter (where passed), count(*) filter (where not passed)) from test.results group by suite order by suite" \
                         -c "select format('FAIL  %s / %s  %s', suite, name, coalesce(detail, '')) from test.results where not passed order by id"
FAILED="$(psql -X -q -At "$DB_URL" -c "select count(*) from test.results where not passed")"
[ "$FAILED" = "0" ] || { echo "FAILED: $FAILED assertion(s)"; exit 1; }

echo "== through the real driver (jsonb parameters round-trip; the payment flows on the fake provider against this database)"
if (cd "$KIT" && node -e "import('postgres')" >/dev/null 2>&1); then
  for t in src/db/postgres.pg.test.ts src/payments/flows.pg.test.ts src/esign/esign.pg.test.ts src/learn/learn.pg.test.ts; do
    (cd "$KIT" && KIT_TEST_PGURL="$DB_URL" node --test --experimental-strip-types --no-warnings "$t" > "${TMPDIR:-/tmp}/kit-pg-test.$$" 2>&1) || { cat "${TMPDIR:-/tmp}/kit-pg-test.$$"; rm -f "${TMPDIR:-/tmp}/kit-pg-test.$$"; echo "FAILED: $t"; exit 1; }
    grep -q '^# skipped 0' "${TMPDIR:-/tmp}/kit-pg-test.$$" || { cat "${TMPDIR:-/tmp}/kit-pg-test.$$"; rm -f "${TMPDIR:-/tmp}/kit-pg-test.$$"; echo "FAILED: $t was skipped"; exit 1; }
    rm -f "${TMPDIR:-/tmp}/kit-pg-test.$$"
    echo "   $t passed"
  done
else
  echo "FAILED: the postgres package is not installed (npm install in packages/kit)"; exit 1
fi
echo "ALL TESTS PASSED"
