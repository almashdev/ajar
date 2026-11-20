# R48 port: where it stands and what is next

A fresh session can resume from this branch (`almash-rebuild`) with this file. Updated at each checkpoint.

## Done (pushed)

1. Ledger package: `packages/ledger` (README has the porting steps). Ajar runs it through migration 0072. Tests: `npm run test:ledger` (42), `npm test`.
2. Rental set: migration 0073 (`docs/changes/0073_rental_charges.md`), DB test `db/tests/99_r48_charges.sql`, pages, emails, dispute kit PDF, extension job.
3. Every-brand list, database part: migration 0074 (notification preferences, comms fallbacks, terms notice, data checks, birthday credit, social plan, lead origin and merge). Applies cleanly.

## In progress (step 3, not finished)

- DB test for 0074: `db/tests/99_r48_every_brand.sql` (not written yet). Then set `\set MARKER`, `API_COUNT` (+9), `DOOR_COUNT` (+8) in `db/tests/02_security.sql`, `SCHEMA_MARKER` in `src/lib/schema-marker.ts` to 0074, and regenerate types (`DATABASE_URL=... node scripts/gen-types.mjs`).
- Server and pages for 0074: `/account/notifications` (api `notify_prefs`, `notify_prefs_save`), the terms pop-up in the account and staff layouts (`terms_pending`, `terms_ack`; Admin page for `terms_publish`), the data-check banner (`data_checks`), birthday on the profile (`birthday_set`), `/staff/social` (`social`, `social_decide`), lead duplicates on `/staff/leads` (`lead_duplicates`, `lead_merge`), lead origin passed by the lead action.
- Tick jobs to add in `src/server/jobs/tick.ts`: `notify_digest_due`, `birthday_credits`, `social_generate` (each returns `notices`).
- Emails to add (templates + `emails/catalogue.json`): `account_digest`, `account_birthday_credit`, `staff_social_plan_ready`.
- UI rules: route `loading.tsx` skeletons, motion tokens, hero logo line-draw, the design lint (`tests/lint`), drive-off hover on vehicle cards only, BIMI SVG from `public/brand`.
- Change record `docs/changes/0074_every_brand.md`, guides (`docs/guides/src`, then `npm run learn:build` and `learn:migration`), release note `docs/releases/r48.md`.

## Not started

4. Native app (Expo / React Native) under `apps/ajar-native`; the Capacitor shell in `apps/ajar` is the older app.
5. Security audit against `security-checklist-reel.md`: write `docs/handoff/SECURITY_AUDIT.md`, a test or a reason for each of the 20.
6. `docs/handoff/GO_LIVE.md` (template `GO_LIVE.example.md`) and `OWNER_STEPS.md`; then one `next build` at the very end, alone.

## Local database for tests

`PGURL_BASE=postgres://postgres@127.0.0.1:55408 bash scripts/test-db.sh`. The cluster is in `/var/lib/postgresql/ajar-r48` (start with pg_ctl, port 55408); stop it when done.
