#!/usr/bin/env bash
# Apply every migration to the database in DATABASE_URL, in order, each in one transaction. Fresh databases only skip
# nothing; an existing database skips the files at or below its schema marker.
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL}"
cd "$(dirname "$0")/.."
# psql's own error lines can carry table values (DETAIL, literal): the log shows them hidden (scripts/mask-sql-errors.sed).
psql() { command psql "$@" 2> >(sed -E -f scripts/mask-sql-errors.sed >&2); }
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f db/bootstrap/roles.sql
at=$(psql "$DATABASE_URL" -tAc "select coalesce((select version from app.schema_marker), 0)" 2>/dev/null || echo 0)
for f in db/migrations/*.sql; do
  n=$((10#$(basename "$f" | cut -c1-4)))
  if [ "$n" -gt "${at:-0}" ]; then psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -1 -f "$f"; echo "applied $(basename "$f")"; fi
done
