# 0075_security_audit: fixes from the R48 security audit

Migration `db/migrations/0075_security_audit.sql`, DB test `db/tests/99_r48_security.sql` (13 checks), lint `tests/lint/security.test.mjs`, unit `src/lib/identity.test.ts`. Full audit: `docs/handoff/SECURITY_AUDIT.md`. Written here: no source row covers it.

| Part | What changed |
| --- | --- |
| Label codes | `app.units_sync` builds the 8-letter item label code from `gen_random_uuid()` bytes instead of `random()`. Existing codes are kept. |
| Database checks | Every view runs as the caller, no materialised view is readable by browser roles, every definer function pins `search_path`, one-time links are single-use, kind-bound and expire, a password change ends app tokens too, no function builds a code from `random()`. |
| Site (no migration) | `clientIp` trusts `CF-Connecting-IP` only; `foldIdentity` NFKC-normalises and lower-cases every email at sign-up, sign-in, links, resets and the app; a new account's address must be ASCII after folding. |
| Mobile API | `/api/m/v1` with opaque bearer tokens on the existing session table (no new function, so the pinned callable list is unchanged). |
