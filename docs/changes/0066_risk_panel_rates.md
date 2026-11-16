# 0066_risk_panel_rates: the risk panel, fraud removal and the rates and fees admin

Migration `db/migrations/0066_risk_panel_rates.sql`, DB test `db/tests/99_yp_risk_rates.sql`. YORENT_PARITY rows 28 and 29 (covered by Whole person on the lead, Person signals timeline, Risk-style flags, Rates and fees admin functions). Written here: Ajar had no risk view yet.

| Part | What changed |
| --- | --- |
| Panel | `app.account_risk`: ID state, card payments (paid, failed, refunded), disputes, claims, cancellations, late returns, lister ratings, copied listings (same title and day price as another lister), flags with a level (Watch 1, Look now 2, Act 3), a score and a timeline (joined, email, ID checks, requests, payments, disputes, claims, suspensions). `d_account_risk` (Admin, Trust and Safety, Support) on the staff account page. |
| Queue | `d_risk_queue` and `/staff/risk`: people active in `risk_queue_days` with a score above 0, most first. |
| Fraud | `d_account_fraud` (Admin, Trust and Safety, reason required): suspends and signs out, `account.fraud_at`/`fraud_by`, archives every listing, cancels requests not yet paid, a Finance to do for paid rentals, audit `account.fraud`. Suspending now writes `account.suspend`/`account.unsuspend` to the audit log. |
| Fees | `renter_fee_min_cents` joins the quote. `d_fees_default_set` (default percents and both minimums), `d_tax_rule_set` (rate and on or off), `d_fee_preview` (what a rental pays on both sides), and `rental_rules` returns the last 30 fee changes. All on `/staff/fees`. |
| Settings | `risk_new_days` 7, `risk_queue_days` 90, `renter_fee_min_cents` 0. |
