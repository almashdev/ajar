# R48 port: where it stands and what is next

A fresh session can resume from this branch (`almash-rebuild`) with this file. Updated at each checkpoint.

## Done (pushed)

1. Ledger package: `packages/ledger` (README has the porting steps, including dating entries in the business time zone). Ajar runs it through migration 0072. Tests: `npm run test:ledger` (42), `npm test`.
2. Rental set: migration 0073 (`docs/changes/0073_rental_charges.md`), DB test `db/tests/99_r48_charges.sql`, pages, emails, dispute kit PDF, extension job.
3. Every-brand list: migration 0074 (`docs/changes/0074_every_brand.md`), DB test `99_r48_every_brand.sql`, pages, jobs, emails, design lint, skeletons.
4. Mobile API v1 (`/api/m/v1`, contract `src/features/mobile/contract.ts`) and the Expo app `apps/ajar-native` (types pass; CI types it too).
5. Security audit: `docs/handoff/SECURITY_AUDIT.md`, all 20 items; fixes in 0075; guides in 0076.
6. `docs/handoff/GO_LIVE.md`, `OWNER_STEPS.md` (Almash Corp D-U-N-S, Apple, Google, Expo, Firebase), release note `docs/releases/r48.md`, `docs/KNOWLEDGE_BASE.md`.

Local checks pass: text, learn, lint, types (site and app), migrations, unit 104, release notes, store app, emails 149, DB 1102, ledger 42, generated types.

## Next

1. Run CI on `almash-rebuild` (Actions, ci, Run workflow): production build, end to end, smoke, contract, SEO audit, npm audit. The deploy job does not run off `main`. Fix anything it finds in this release.
2. Owner clicks in GO_LIVE, then merge to `main` and deploy.

Machine rule: no local `next build` or e2e on the shared build machine; heavy commands go through `/home/claude/bin/heavy`.

## Local database for tests

`PGURL_BASE=postgres://postgres@127.0.0.1:55408 bash scripts/test-db.sh`. The cluster is in `/var/lib/postgresql/ajar-r48` (start with pg_ctl, port 55408); stop it when done.
