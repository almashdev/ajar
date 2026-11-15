# 0053_accounting_sync: invoices, refunds and payouts pushed to the books

Migration `db/migrations/0053_accounting_sync.sql`, DB test `db/tests/99_yp_accounting.sql`, unit test `src/lib/accounting.test.ts`. New build YP-39. Written here: no source row covers it.

| Part | What changed |
| --- | --- |
| Connection | `app.acct_link` (one row: Xero or QuickBooks, connected, paused or disconnected, since when, by whom). Keys live only in the server's environment (`XERO_CLIENT_ID`, `XERO_CLIENT_SECRET`, optional `XERO_TENANT_ID`; account codes `ACCT_CODE_SALES/FEES/PAYOUTS/TAX`, defaults 200, 260, 310, 820). Only money from `connected_at` on is pushed. |
| Queue | `app.acct_push` (invoice, sale, refund, payout; one row per record, so a replay pushes nothing twice). `acct_due` queues paid rentals, paid sales, done refunds and sent payouts, and hands over a batch with each record's payload (`app.acct_payload`); `acct_result` records the books' id or the error, backs off (5, 10, 20 minutes) and after `acct_max_tries` stops with a Finance to do, alert and `staff_acct_failed` email. |
| Adapter | `src/integrations/accounting`: Xero custom connection (client credentials), invoices (ACCREC), credit notes for refunds, bills (ACCPAY) for lister payouts; tax as its own line so the books match Ajar's totals to the cent (`src/lib/accounting.ts` refuses a payload whose lines do not add up). Fake outside production (`ACCOUNTING_MODE`). |
| Job | `accounting` every 5 minutes (20 jobs). |
| Staff | `/staff/accounting` (Admin and Finance): connection, key state, counts, pushes; Admin connects, pauses, resumes, disconnects (`acct_connect`); Finance or Admin retries or marks entered by hand (`acct_retry`). |
| Settings | `acct_auto` (true), `acct_max_tries` (5). |

Defaults to confirm: QuickBooks can be chosen but pushes stop with a clear message until its keys and token refresh are added (Xero is live); tax goes as a line on a no-tax invoice rather than through the books' tax codes.
