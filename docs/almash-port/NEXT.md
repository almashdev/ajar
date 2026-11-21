# R48 port: where it stands and what is next

A fresh session can resume from this branch (`almash-rebuild`) with this file. Updated at each checkpoint.

## Done (pushed)

1. Ledger package: `packages/ledger` (README has the porting steps). Ajar runs it through migration 0072. Tests: `npm run test:ledger` (42), `npm test`.
2. Rental set: migration 0073 (`docs/changes/0073_rental_charges.md`), DB test `db/tests/99_r48_charges.sql`, pages, emails, dispute kit PDF, extension job.
3. Every-brand list: migration 0074 (`docs/changes/0074_every_brand.md`), DB test `99_r48_every_brand.sql`, pages, jobs, emails, design lint, skeletons. DB suite 1091 assertions pass; types pass.
4. Mobile API v1 (`/api/m/v1`, contract `src/features/mobile/contract.ts`, handlers `src/server/mobile.ts`, test `contract.test.ts`) and the Expo app `apps/ajar-native` (README there). Unit 96 pass.

## In progress

5. Security audit: `docs/handoff/SECURITY_AUDIT.md`, one line per item of `security-checklist-reel.md` with a test or a reason.

## Not started

6. `docs/handoff/GO_LIVE.md` (template `GO_LIVE.example.md`), refresh `OWNER_STEPS.md` (Almash Corp D-U-N-S, Apple, Google, Expo), release note `docs/releases/r48.md`; then one `next build` at the very end, alone.

## Local database for tests

`PGURL_BASE=postgres://postgres@127.0.0.1:55408 bash scripts/test-db.sh`. The cluster is in `/var/lib/postgresql/ajar-r48` (start with pg_ctl, port 55408); stop it when done.
