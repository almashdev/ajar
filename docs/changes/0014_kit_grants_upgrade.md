# 0014_kit_grants_upgrade: kit 0.1.1 grants and indexes

Migration `db/migrations/0014_kit_grants_upgrade.sql`. The kit 0.1.1 upgrade template (server role grants on purpose, search_path with pg_temp last, audit log refuses TRUNCATE, foreign key indexes), then the same posture for Ajar tables: the server role calls `app.api` and `app.door` only and has no direct table access. The careers apply setting is removed (the central feed carries `apply_url`).

Tests: `db/tests/02_security.sql`. Staff guide: no change.
