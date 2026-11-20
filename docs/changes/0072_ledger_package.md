# 0072_ledger_package: the ledger as a package

Migration `db/migrations/0072_ledger_package.sql`, package `packages/ledger` (its own suite: `npm run test:ledger`, 42 checks on a host stub; unit tests in `packages/ledger/src`), Ajar's suite `db/tests/99_yp_ledger.sql` unchanged and passing. Owner rule (2026-11-15): Ajar builds the in-house ledger first and the other businesses port it. Written here: no source row covers it.

| Part | What changed |
| --- | --- |
| Package | `packages/ledger`: brand-neutral SQL templates (core, starter chart, posting for the kit's payment tables), a renderer, the report tables, CSV (formula cells defused) and PDF, a host contract and a porting guide. |
| Ajar | The installed ledger functions are replaced in place by the package's version 1.0.0 (same tables, entries and reports). `scripts/ledger-pkg.test.mjs` fails when the migration and the package differ. |
| Hooks | Ajar's own events moved out of the sweep into `ledger_extra_due` and `ledger_extra_post` (wallet 30, lister fees 40 and 50, tips 100); `ledger_parts` is unchanged. |
| Journal kinds | `journal.kind` is any short lower-case word, so new kinds (charges, deposits) need no core change. |
| Code | `src/features/staff/ledger.ts` and the export route use the package. |
