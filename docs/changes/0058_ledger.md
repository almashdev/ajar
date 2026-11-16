# 0058_ledger: Ajar's own books replace the push to Xero or QuickBooks

Migration `db/migrations/0058_ledger.sql`, DB test `db/tests/99_yp_ledger.sql` (replaces `99_yp_accounting.sql`). Owner change 2026-11-15. Written here: no source row covers it.

| Part | What changed |
| --- | --- |
| Retired | 0053's push: `acct_link`, `acct_push`, `acct_payload`, `api_acct_due`, `api_acct_result`, `d_acct_connect`, `d_acct_retry`, settings `acct_auto` and `acct_max_tries`, open `acct_failed` to dos closed. Code: `src/integrations/accounting`, `src/lib/accounting.ts` and its test, the `accounting` tick job, the connect page, the `staff_acct_failed` email and the server keys (`XERO_*`, `QBO_*`, `ACCT_CODE_*`, `ACCOUNTING_MODE`, no longer read). |
| Chart | `app.ledger_account`: 21 accounts with Canadian defaults and the GST34 line each feeds (101 revenue, 103 tax collected, 106 ITCs). |
| Entries | `app.journal` (one per event, `source_key` unique so an event posts once) and `app.journal_line` (debit or credit, party for lister and wallet lines). A deferred constraint trigger refuses any entry whose debits and credits differ; entries cannot be updated or deleted (reverse instead). |
| Posting | `app.api_ledger_sweep` (tick job `ledger`, every minute): card and hand-recorded payments (split into renter fee, commission, GST/HST and the lister's share, card fee at the Settings rate), deposit holds collected for claims, refunds (the payment's split in proportion, fees to 4900), wallet credit (gifts and adjustments as goodwill, spending and returns through the rental), cash-rental fees owed by listers and their settling, payouts and their reversals, chargebacks opened, won and lost. Amounts in the base currency at the day's rate. A failure becomes a Finance to do and the rest still posts. |
| Periods | `app.ledger_period`: Finance or Admin closes an ended month (not while posting problems are open), Admin reopens. Manual entries into a closed month are refused; automatic ones land on the first open day after. |
| Reports | `app.ledger_report` behind `d_accounting` (Finance, Admin): trial balance, P&L, balance sheet, general ledger, GST/HST return (lines 101 to 109), payouts owed by lister, manual entries. `/staff/accounting` and `/staff/accounting/export` (CSV and PDF). |
| Manual | `d_ledger_entry` (up to 8 lines, balanced, audited; reversal of a manual entry once) and `d_ledger_period`. |
| Statement | `staff_ledger_statement` to Finance on the 1st for last month (P&L totals, GST/HST lines 103, 106, 109, owed to listers). |
| Settings | `ledger_on`, `ledger_card_fee_bps` 290, `ledger_card_fee_cents` 30, `ledger_purchase_tax_bps` 1300, `ledger_statement_on`. |
| Tips | Account 2200 is ready; tips post to it when tips ship. |
