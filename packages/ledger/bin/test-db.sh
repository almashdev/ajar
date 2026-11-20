#!/usr/bin/env bash
# The package's database suite: a throwaway database, the host stub, the three templates rendered with the defaults,
# then sql/test/core.test.sql. PGURL_BASE is a server you may create databases on (never a shared one).
set -euo pipefail
BASE="${PGURL_BASE:-postgres://postgres@127.0.0.1:55408}"
DB="ledger_pkg_$$"
cd "$(dirname "$0")/.."
psql "$BASE/postgres" -q -c "create database $DB"
trap 'psql "$BASE/postgres" -q -c "drop database if exists $DB with (force)"' EXIT
U="$BASE/$DB"
psql "$U" -v ON_ERROR_STOP=1 -q -f sql/test/host-stub.sql
for t in core chart-ca kit-payments; do node bin/render.mjs "$t" | psql "$U" -v ON_ERROR_STOP=1 -q -1 -f -; done
psql "$U" -v ON_ERROR_STOP=1 -q -f sql/test/core.test.sql 2>&1 | grep -E "ok:|FAILED|ERROR" | sed 's/^psql:[^ ]* NOTICE:  //' > /tmp/ledger_pkg_$$.out || true
bad=$(grep -cE "FAILED|ERROR" /tmp/ledger_pkg_$$.out || true); n=$(grep -c "^ok:" /tmp/ledger_pkg_$$.out || true)
grep -E "FAILED|ERROR" /tmp/ledger_pkg_$$.out || true; rm -f /tmp/ledger_pkg_$$.out
echo "ledger package suite: $n passed, $bad failed"
[ "$bad" = 0 ] && [ "$n" -gt 0 ]
