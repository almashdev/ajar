#!/usr/bin/env bash
# The full local check (the same steps as the CI check job, in the same order). Everything must pass before a push.
#   PGURL_BASE=postgres://postgres@127.0.0.1:55408 PORT=3108 bash scripts/check-all.sh
set -euo pipefail
cd "$(dirname "$0")/.."
BASE="${PGURL_BASE:-postgres://postgres@127.0.0.1:55408}"; PORT="${PORT:-3108}"
LOCK="${HEAVY_LOCK:-}"; run() { if [ -n "$LOCK" ]; then flock -o "$LOCK" "$@"; else "$@"; fi; }
step() { echo; echo "== $1"; }
step "text check";        bash node_modules/@almash/kit/bin/check-text.sh
step "check-in wording"; node node_modules/@almash/kit/bin/check-checkin-wording.mjs
step "learn check";       npm run -s learn:check
step "old features";      npm run -s check:old-features
step "lint";              run npx eslint --max-warnings=0 .
step "types";             run npx tsc --noEmit
step "migration guard";   node node_modules/@almash/kit/bin/check-migrations.mjs
step "notification registry (REQ-030)"; node node_modules/@almash/kit/bin/check-notification-registry.mjs
step "notification map (REQ-120)"; node node_modules/@almash/kit/bin/notification-map.mjs
step "unit tests";        npm test --silent
step "agents (REQ-050)";   node node_modules/@almash/kit/bin/agents-sql.mjs --check
step "release notes";     node scripts/release-notes.mjs --check
step "store app";         node apps/ajar/scripts/check-app.mjs
step "app parity file";   (cd apps/ajar-native && node scripts/merge-parity.mjs --check)
step "emails";            node --experimental-strip-types --no-warnings emails/check.mjs
step "database suite";    PGURL_BASE="$BASE" bash scripts/test-db.sh
step "ledger package";    PGURL_BASE="$BASE" bash node_modules/@almash/kit/bin/ledger-test-db.sh
step "generated types";   DB=ajar_types_$$; psql "$BASE/postgres" -q -c "create database $DB"; DATABASE_URL="$BASE/$DB" bash scripts/migrate.sh >/dev/null; DATABASE_URL="$BASE/$DB" node scripts/gen-types.mjs; psql "$BASE/postgres" -q -c "drop database $DB with (force)"; git diff --exit-code --stat src/lib/db/types.ts
step "build";             run npm run -s build
step "e2e, contract, SEO audit"; DB=ajar_e2e_$$; psql "$BASE/postgres" -q -c "create database $DB"; trap 'psql "$BASE/postgres" -q -c "drop database if exists $DB with (force)"' EXIT
DATABASE_URL="$BASE/$DB" bash scripts/migrate.sh >/dev/null
# the app connects as a login role that only has the server role's rights (no superuser, no BYPASSRLS), as on the server
psql "$BASE/postgres" -q -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'ajar_app_e2e') then create role ajar_app_e2e login in role service_role; end if; end \$\$" -c "alter role ajar_app_e2e password 'e2e-app-pw'"
APP_DATABASE_URL="$(echo "$BASE" | sed -E 's#//[^@]*@#//ajar_app_e2e:e2e-app-pw@#')/$DB" DATABASE_URL="$BASE/$DB" PORT="$PORT" node --experimental-strip-types --no-warnings tests/e2e/run.mjs
step "live mode without keys"; APP_DATABASE_URL="$(echo "$BASE" | sed -E 's#//[^@]*@#//ajar_app_e2e:e2e-app-pw@#')/$DB" DATABASE_URL="$BASE/$DB" PORT="$PORT" node --no-warnings tests/e2e/live.mjs
step "npm audit";         npm audit --omit=dev --audit-level=high || { echo "npm audit could not run or found a high finding"; exit 1; }
echo; echo "ALL CHECKS PASSED"
