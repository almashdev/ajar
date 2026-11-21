# @almash/ledger

The in-house double-entry ledger of an Almash business (owner rule 2026-11-15: accounting is local in every build, no
outside accounting service). Built in Ajar first; every other business ports it from this folder.

What it gives a business:

- A chart of accounts (Canadian starter chart, CRA return lines on the tax accounts).
- Journal entries that always balance: a deferred constraint checks every entry at commit. Entries are never changed
  or removed; a mistake is fixed by a reversing entry.
- Automatic, idempotent posting of every money event: each event has a source key and posts once, whatever runs twice.
  Payments, refunds, payouts, payouts that came back and chargebacks from the kit's payment tables are covered by the
  package; the business adds its own events (credits, fees, tips, charges) through three small hooks.
- Manual journals (up to 8 lines), audited, with one-click reversal.
- Month close and lock: a closed month refuses manual entries, an automatic entry lands in the first open month and
  keeps its event date. Finance closes, only an Admin reopens.
- Reports from one function: general ledger, profit and loss, balance sheet, trial balance, GST/HST return by CRA
  line (101, 103, 104, 105, 106, 108, 109), what is owed per party, manual entries.
- CSV and PDF export of every report, and the monthly statement notice for Finance on the 1st.

## Files

| Path | What |
|---|---|
| `sql/core.sql.tmpl` | Tables, triggers, `ledger_post`, `ledger_alloc`, `ledger_currency`, `ledger_base`, `ledger_report`, `d_accounting`, `d_ledger_entry`, `d_ledger_period`, the default hooks |
| `sql/chart-ca.sql.tmpl` | The starter chart. The codes the posting relies on are fixed; add your own after it |
| `sql/kit-payments.sql.tmpl` | `ledger_payment`, `ledger_refund`, `api_ledger_sweep` for `app.payment`, `app.payout`, `app.payment_dispute` |
| `sql/test/host-stub.sql` | The host contract as the smallest database that satisfies it |
| `sql/test/core.test.sql` | The package's own database suite (42 checks), run on the stub |
| `bin/render.mjs` | Fills a template: `node packages/ledger/bin/render.mjs core --tz America/Toronto` |
| `bin/test-db.sh` | Runs the database suite on a throwaway database |
| `src/index.ts` | A report as titled tables and as CSV (formula cells defused) |
| `src/pdf.ts` | A report as a PDF (`pdf-lib`, loaded on demand) |

## Host contract

The database must already have, in schema `app` (a business built on the Almash kit has all of it; see the stub):

- `app.staff (id uuid, name text)`, `app.me()` (the acting staff id), `app.need_role(variadic text[])` (raises when the
  acting staff member has none of the roles), `app.staff_emails(variadic text[])` (a JSON array of addresses).
- `app.setting_bool(key)`, `app.setting_int(key)` with the settings `ledger_on`, `ledger_statement_on`,
  `ledger_card_fee_bps`, `ledger_card_fee_cents`.
- `app.todo` with a unique open `subject`, and `app.audit_log (actor, action, subject, detail)`.
- A party table with `id`, `name`, `email` (placeholder `PARTY_TABLE`).
- For `kit-payments`: the kit's `app.payment`, `app.payout`, `app.payment_dispute`.

## Port it to a business (about an hour)

1. Copy this folder to `packages/ledger` unchanged. Add the two path aliases (`@almash/ledger`,
   `@almash/ledger/pdf`) to `tsconfig.json` and the test globs to `npm test`.
2. Write `scripts/ledger-params.mjs` with the business's values (copy Ajar's): `TZ`, `PARTY_TABLE`, `PAYABLE_CODE`,
   `PAYABLE_NAME`, `CURRENCY_SQL`, `TO_BASE_SQL` (leave the defaults for one currency), `ACCOUNTING_URL`.
3. New migration: the four settings, then `render('core')`, `render('chart-ca')`, `render('kit-payments')` between the
   `-- >>> @almash/ledger` markers, then the business's own accounts, its allow-list rows and row security for
   `ledger_account`, `ledger_period`, `journal`, `journal_line` (nothing for `anon`, `authenticated` or `PUBLIC`).
4. Replace the hooks in the same migration (`create or replace`):
   - `app.ledger_parts(p_ref, p_kind)`: what a payment pays for, from its reference, as weighted parts
     `[{a, cents, party}]`. Revenue to 40xx, tax to 2100, what is owed to a partner to the payable account with the
     party. Null means "nobody claims it" (it waits in 2400).
   - `app.ledger_extra_due(p_limit)` and `app.ledger_extra_post(key, order, id)`: the business's own events.
   - Date every entry in the business's own time zone, `(now() at time zone '<TZ>')::date` or the event's own
     time converted the same way, never `current_date`: the server runs in UTC, so an evening event would land on
     the next day and fall outside the month's reports.
5. Add the minute job: `api('ledger_sweep', {limit: 500})`, then send the notices it returns (`staff_ledger_statement`).
6. Add the Accounting page and the export route (copy `src/app/staff/accounting` from Ajar; they only call
   `d_accounting`, `ledgerTables`, `ledgerCsv`, `ledgerPdf`).
7. Copy `scripts/ledger-pkg.test.mjs`: it fails when the migration and the package differ, so the installed ledger
   never drifts. Run `npm run test:ledger` and the business's own DB tests for its hooks.

A later package version reaches a business as a new migration holding
`render(name, params, { only: ['functions'], replace: true })`, which is how Ajar itself moved onto the package
(`db/migrations/0072_ledger_package.sql`).

## Rules that keep the books right

- Never write to `journal` or `journal_line` directly. Post with `app.ledger_post(key, kind, day, ref, memo, lines)`.
- A source key names the event (`pay:<id>`, `refund:<id>`, `tip:<id>`): the same event can never post twice.
- Amounts are integer cents in the base currency; turn other currencies with `app.ledger_base` on the event's day.
- Split with `app.ledger_alloc`: it keeps every cent and puts the odd ones on the largest part.
- Tax accounts carry a `cra_line`; the return is built from those, so a new revenue account needs `cra_line = '101'`.
